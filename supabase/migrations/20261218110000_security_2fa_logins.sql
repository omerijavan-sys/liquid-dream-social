-- Safety batch, part 1: make two-step login real, give people recovery codes, and tell them about new sign-ins.
--
-- 1. aal_ok(): true when the session has passed the second step (aal2), or the account has no two-step login.
--    Restrictive policies below use it so a stolen password alone can't read messages or change money settings.
--    (The app also shows a code screen right after sign-in; this part is what the server enforces.)
-- 2. Recovery codes, for someone who lost their authenticator app.
-- 3. Sign-in history and a "new sign-in" alert.

create or replace function public.aal_ok() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
revoke all on function public.aal_ok() from public, anon;
grant execute on function public.aal_ok() to authenticated;

-- Sensitive tables only need the second step when the account has it switched on.
do $$
declare t text;
begin
  foreach t in array array['messages', 'wallet_transactions', 'payment_cards', 'wallet_pins', 'user_settings', 'creator_payout_accounts', 'premium_billing', 'billing_customers']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop policy if exists "Require two-step session" on public.%I', t);
      execute format('create policy "Require two-step session" on public.%I as restrictive for all to authenticated using ((select public.aal_ok())) with check ((select public.aal_ok()))', t);
    end if;
  end loop;
end $$;
-- Profile edits (name, bio, links) need it too, but reading profiles stays open to everyone.
drop policy if exists "Require two-step session" on public.profiles;
create policy "Require two-step session" on public.profiles as restrictive for update to authenticated
  using ((select public.aal_ok())) with check ((select public.aal_ok()));

-- ---------------------------------------------------------------- recovery codes
create table if not exists public.mfa_recovery_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  code_hash text not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists mfa_recovery_codes_user on public.mfa_recovery_codes (user_id) where used_at is null;
create table if not exists public.mfa_recovery_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists mfa_recovery_attempts_user on public.mfa_recovery_attempts (user_id, at desc);
alter table public.mfa_recovery_codes enable row level security;
alter table public.mfa_recovery_attempts enable row level security;
revoke all on public.mfa_recovery_codes, public.mfa_recovery_attempts from anon, authenticated;
-- No policies: only the functions below can touch them.

create or replace function public._recovery_hash(_uid uuid, _code text) returns text
language sql immutable as $$ select encode(sha256(convert_to(lower(btrim(_code)) || ':' || _uid::text, 'UTF8')), 'hex') $$;
revoke all on function public._recovery_hash(uuid, text) from public, anon, authenticated;

-- Makes 8 new one-time codes (and cancels any old ones). Only from a session that has passed the second step.
create or replace function public.generate_recovery_codes() returns text[]
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid(); codes text[] := '{}'; c text; i int;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from auth.mfa_factors f where f.user_id = me and f.status = 'verified') then
    raise exception 'Turn on two-step login first' using errcode = '42501';
  end if;
  if coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then raise exception 'Enter your authenticator code first' using errcode = '42501'; end if;
  delete from public.mfa_recovery_codes where user_id = me;
  for i in 1..8 loop
    c := substr(replace(gen_random_uuid()::text, '-', ''), 1, 5) || '-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 5);
    codes := codes || c;
    insert into public.mfa_recovery_codes (user_id, code_hash) values (me, public._recovery_hash(me, c));
  end loop;
  return codes;
end $$;
revoke all on function public.generate_recovery_codes() from public, anon;
grant execute on function public.generate_recovery_codes() to authenticated;

create or replace function public.recovery_codes_left() returns integer
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.mfa_recovery_codes where user_id = auth.uid() and used_at is null
$$;
revoke all on function public.recovery_codes_left() from public, anon;
grant execute on function public.recovery_codes_left() to authenticated;

-- Someone who lost their authenticator uses one code: it is burned, two-step login is switched off, and all other
-- codes are cancelled. They can turn it back on afterwards. Five wrong guesses lock this for an hour.
create or replace function public.use_recovery_code(_code text) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := auth.uid(); ok uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if (select count(*) from public.mfa_recovery_attempts where user_id = me and at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many tries. Wait an hour and try again' using errcode = '53400';
  end if;
  select id into ok from public.mfa_recovery_codes
   where user_id = me and used_at is null and code_hash = public._recovery_hash(me, coalesce(_code, '')) for update;
  if ok is null then
    insert into public.mfa_recovery_attempts (user_id) values (me);
    return false;
  end if;
  update public.mfa_recovery_codes set used_at = now() where id = ok;
  delete from public.mfa_recovery_codes where user_id = me and used_at is null;
  delete from auth.mfa_factors where user_id = me;
  delete from public.mfa_recovery_attempts where user_id = me;
  begin
    insert into public.notifications (user_id, actor_id, type, body)
    values (me, me, 'security', 'Two-step login was switched off with a recovery code. Turn it back on in Settings → Password and security.');
  exception when others then null;
  end;
  return true;
end $$;
revoke all on function public.use_recovery_code(text) from public, anon;
grant execute on function public.use_recovery_code(text) to authenticated;

-- ---------------------------------------------------------------- sign-in history and alerts
create table if not exists public.login_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  device_id text not null check (char_length(device_id) between 8 and 64),
  label text not null check (char_length(label) between 1 and 80),
  created_at timestamptz not null default now()
);
create index if not exists login_events_user on public.login_events (user_id, created_at desc);
alter table public.login_events enable row level security;
revoke all on public.login_events from anon, authenticated;
grant select on public.login_events to authenticated;
drop policy if exists "Own sign-ins" on public.login_events;
create policy "Own sign-ins" on public.login_events for select to authenticated using (user_id = auth.uid());

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'follow','like','comment','mention','message','reel_like','follow_request','follow_accept',
  'collab','collab_accept','sticker','map_share','blend_invite','blend_accept','verification','security'
]));

-- The app calls this when someone signs in (at most once every few hours per device). A device this account hasn't
-- used before, on an account that has signed in before, sends a "new sign-in" alert.
create or replace function public.record_login(_device text, _label text) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); dev text := btrim(coalesce(_device, '')); lab text := left(btrim(coalesce(_label, '')), 80); is_new boolean;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if char_length(dev) < 8 or char_length(dev) > 64 or lab = '' then raise exception 'Bad device' using errcode = '22023'; end if;
  is_new := not exists (select 1 from public.login_events where user_id = me and device_id = dev);
  if is_new and exists (select 1 from public.login_events where user_id = me) then
    begin
      insert into public.notifications (user_id, actor_id, type, body)
      values (me, me, 'security', 'New sign-in on ' || lab || '. If this wasn''t you, change your password and turn on two-step login.');
    exception when others then null;
    end;
  end if;
  insert into public.login_events (user_id, device_id, label) values (me, dev, lab);
  delete from public.login_events where user_id = me and id not in (select id from public.login_events where user_id = me order by created_at desc limit 50);
  return is_new;
end $$;
revoke all on function public.record_login(text, text) from public, anon;
grant execute on function public.record_login(text, text) to authenticated;

-- One row per device: when it was first and last used.
create or replace function public.my_devices() returns table (device_id text, label text, first_seen timestamptz, last_seen timestamptz)
language sql stable security definer set search_path = public as $$
  select e.device_id, (array_agg(e.label order by e.created_at desc))[1], min(e.created_at), max(e.created_at)
    from public.login_events e where e.user_id = auth.uid() group by e.device_id order by max(e.created_at) desc
$$;
revoke all on function public.my_devices() from public, anon;
grant execute on function public.my_devices() to authenticated;
