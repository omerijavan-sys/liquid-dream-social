-- Notification preferences: mute whole kinds of alerts, and quiet hours that also silence phone pushes while the app is
-- closed (until now quiet hours only worked on the device with the app open).
--
-- Muting a kind stops both the in-app alert and the push. Quiet hours only stop pushes: the alert still lands in the
-- list. Security, verification and moderation alerts can't be muted.
-- Every place that sends a push asks _push_ok() first, so nothing sends around these settings.

create table if not exists public.notification_prefs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  muted text[] not null default '{}',
  quiet_on boolean not null default false,
  quiet_from integer not null default 1320 check (quiet_from between 0 and 1439),   -- minutes after midnight, 22:00
  quiet_to integer not null default 420 check (quiet_to between 0 and 1439),        -- 07:00
  calls_in_quiet boolean not null default true,
  updated_at timestamptz not null default now(),
  check (muted <@ array['likes','comments','follows','mentions','messages','groups','calls','money','other']::text[])
);
alter table public.notification_prefs enable row level security;
revoke all on public.notification_prefs from anon, authenticated;
grant select, insert, update on public.notification_prefs to authenticated;
drop policy if exists "Own prefs: read" on public.notification_prefs;
create policy "Own prefs: read" on public.notification_prefs for select to authenticated using (user_id = auth.uid());
drop policy if exists "Own prefs: write" on public.notification_prefs;
create policy "Own prefs: write" on public.notification_prefs for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Own prefs: change" on public.notification_prefs;
create policy "Own prefs: change" on public.notification_prefs for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Which switch a notification type belongs to. null = always delivered.
create or replace function public._notif_category(_type text) returns text
language sql immutable as $$
  select case
    when _type in ('like', 'reel_like') then 'likes'
    when _type in ('comment', 'reel_comment') then 'comments'
    when _type in ('follow', 'follow_request', 'follow_accept') then 'follows'
    when _type in ('mention', 'tag') then 'mentions'
    when _type = 'message' then 'messages'
    when _type in ('verification', 'security', 'moderation') then null
    else 'other'
  end
$$;

-- True when this person wants a push of this kind right now.
create or replace function public._push_ok(_uid uuid, _cat text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare p public.notification_prefs; tz text; mins integer; quiet boolean;
begin
  if _cat is null then return true; end if;
  select * into p from public.notification_prefs where user_id = _uid;
  if not found then return true; end if;
  if _cat = any (p.muted) then return false; end if;
  if p.quiet_on and not (_cat = 'calls' and p.calls_in_quiet) then
    select pr.tz into tz from public.profiles pr where pr.user_id = _uid;
    if tz is null or not exists (select 1 from pg_timezone_names n where n.name = tz) then tz := 'Africa/Nairobi'; end if;
    mins := extract(hour from now() at time zone tz)::int * 60 + extract(minute from now() at time zone tz)::int;
    quiet := case when p.quiet_from <= p.quiet_to then mins >= p.quiet_from and mins < p.quiet_to else mins >= p.quiet_from or mins < p.quiet_to end;
    if quiet then return false; end if;
  end if;
  return true;
end $$;
revoke all on function public._push_ok(uuid, text) from public, anon, authenticated;

-- For the push sender (service role): keep only the people who want this kind of push now.
create or replace function public.push_filter(_users uuid[], _cat text) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(u), '{}') from unnest(_users) u where public._push_ok(u, _cat)
$$;
revoke all on function public.push_filter(uuid[], text) from public, anon, authenticated;
grant execute on function public.push_filter(uuid[], text) to service_role;

-- A muted kind never becomes an alert at all.
create or replace function public._notif_respect_prefs() returns trigger
language plpgsql security definer set search_path = public as $$
declare cat text := public._notif_category(new.type);
begin
  if cat is not null and exists (select 1 from public.notification_prefs p where p.user_id = new.user_id and cat = any (p.muted)) then
    return null;
  end if;
  return new;
exception when others then return new;
end $$;
revoke all on function public._notif_respect_prefs() from public, anon, authenticated;
drop trigger if exists notif_respect_prefs on public.notifications;
create trigger notif_respect_prefs before insert on public.notifications for each row execute function public._notif_respect_prefs();

-- ---------------------------------------------------------------- every push path asks first
create or replace function public.push_notification_row()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _s text;
begin
  if new.type = 'message' or new.actor_id is null or new.actor_id = new.user_id then return new; end if; -- messages push on their own
  if not public._push_ok(new.user_id, public._notif_category(new.type)) then return new; end if;
  if not exists (select 1 from public.push_tokens where user_id = new.user_id) then return new; end if;
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(
    url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')),
    body := jsonb_build_object('notification', new.id));
  return new;
exception when others then return new; -- never block a like or follow because a push failed
end $$;

create or replace function public.notify_new_message() returns trigger language plpgsql security definer set search_path = public as $$
declare _s text;
begin
  if not public._push_ok(new.receiver_id, 'messages') then return new; end if;
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(
    url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')),
    body := jsonb_build_object('id', NEW.id));
  return NEW;
exception when others then return NEW; -- never block sending a message because a push failed
end $$;

create or replace function public.notify_new_call() returns trigger language plpgsql security definer set search_path = public as $$
declare _s text;
begin
  if not public._push_ok(new.receiver_id, 'calls') then return new; end if;
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(
    url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')),
    body := jsonb_build_object('call', NEW.id));
  return NEW;
exception when others then return NEW;
end $$;

-- Web push for a direct message.
create or replace function public.trg_push_message() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _name text;
begin
  if not public._push_ok(new.receiver_id, 'messages') then return new; end if;
  select coalesce(display_name, username, 'Someone') into _name from public.profiles where user_id = new.sender_id;
  perform public.notify_push(new.receiver_id, coalesce(_name,'New message'), left(new.content, 120), '/messages');
  return new;
end $$;

create or replace function public.trg_push_wallet() returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _title text; _body text; _s text;
begin
  if new.type in ('receive','topup') and coalesce(new.note,'') not like 'Withdrawal%' and public._push_ok(new.user_id, 'money') then
    _title := case when new.type = 'topup' then 'Top-up successful' else 'You received money' end;
    _body := 'KES ' || to_char(new.amount, 'FM999,999,990.00') || coalesce(' · ' || nullif(new.note,''), '');
    perform public.notify_push(new.user_id, _title, _body, '/wallet');
    begin
      if exists (select 1 from public.push_tokens where user_id = new.user_id) then
        select value into _s from public.app_private where key = 'push_secret';
        perform net.http_post(
          url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
          headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')),
          body := jsonb_build_object('alert', jsonb_build_object('user', new.user_id, 'title', _title, 'body', _body, 'url', '/wallet')));
      end if;
    exception when others then null;
    end;
  end if;
  return new;
end $$;
