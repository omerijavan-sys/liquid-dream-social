-- Safety batch, part 2: appeals, manual tag approval, and rate limits.
--
-- 1. Appeals: every post or reel an admin removes is recorded (with a copy) so its owner can see why and appeal; banned
--    people can appeal their ban. Admins uphold or reverse. A reversal lifts the ban or puts the content back.
-- 2. Tag approval: a person can ask to approve tags before they show on their profile.
-- 3. Rate limits for messages, reports and follows, so one account can't flood the app.

-- ================================================================== 1. appeals
create table if not exists public.moderation_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null default 'content_removed' check (kind in ('content_removed')),
  source_table text not null check (source_table in ('posts', 'reels')),
  reason text not null check (char_length(reason) between 3 and 300),
  snapshot jsonb not null,
  removed_by uuid references auth.users(id) on delete set null,
  restored boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists moderation_actions_user on public.moderation_actions (user_id, created_at desc);

create table if not exists public.appeals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('ban', 'removal')),
  action_id uuid references public.moderation_actions(id) on delete cascade,
  message text not null check (char_length(message) between 10 and 1000),
  status text not null default 'open' check (status in ('open', 'upheld', 'reversed')),
  reply text check (reply is null or char_length(reply) <= 500),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((kind = 'removal') = (action_id is not null))
);
create unique index if not exists appeals_one_per_removal on public.appeals (action_id) where action_id is not null;
create index if not exists appeals_open on public.appeals (status, created_at);

alter table public.moderation_actions enable row level security;
alter table public.appeals enable row level security;
revoke all on public.moderation_actions, public.appeals from anon, authenticated;
grant select on public.moderation_actions, public.appeals to authenticated;
drop policy if exists "Actions: own or staff" on public.moderation_actions;
create policy "Actions: own or staff" on public.moderation_actions for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin') or public.is_minor_admin(auth.uid()));
drop policy if exists "Appeals: own or staff" on public.appeals;
create policy "Appeals: own or staff" on public.appeals for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin') or public.is_minor_admin(auth.uid()));

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'follow','like','comment','mention','message','reel_like','follow_request','follow_accept',
  'collab','collab_accept','sticker','map_share','blend_invite','blend_accept','verification','security','moderation'
]));

create or replace function public._is_staff(_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select _uid is not null and (public.has_role(_uid, 'admin') or public.is_minor_admin(_uid))
$$;
revoke all on function public._is_staff(uuid) from public, anon, authenticated;

create or replace function public._notify_moderation(_to uuid, _from uuid, _ref uuid, _body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, actor_id, type, ref_id, body) values (_to, _from, 'moderation', _ref, _body);
exception when others then null;
end $$;
revoke all on function public._notify_moderation(uuid, uuid, uuid, text) from public, anon, authenticated;

-- Staff remove a post or reel with a reason: a copy is kept for 30 days of appeals and the owner is told why.
create or replace function public.remove_content(_table text, _id uuid, _reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); snap jsonb; owner uuid; aid uuid; why text := btrim(coalesce(_reason, ''));
begin
  if not public._is_staff(me) then raise exception 'Staff only' using errcode = '42501'; end if;
  if _table not in ('posts', 'reels') then raise exception 'Unknown content' using errcode = '22023'; end if;
  if char_length(why) < 3 then raise exception 'Give a reason' using errcode = '22023'; end if;
  why := left(why, 300);
  execute format('select to_jsonb(t), t.user_id from public.%I t where t.id = $1', _table) into snap, owner using _id;
  if snap is null then raise exception 'Not found' using errcode = '22023'; end if;
  if owner is not null and owner <> me and not public.has_role(me, 'admin') and (public.has_role(owner, 'admin') or public.is_minor_admin(owner)) then
    raise exception 'Staff can''t remove another admin''s content' using errcode = '42501';
  end if;
  insert into public.moderation_actions (user_id, source_table, reason, snapshot, removed_by) values (owner, _table, why, snap, me) returning id into aid;
  execute format('delete from public.%I where id = $1', _table) using _id;
  perform public._notify_moderation(owner, me, aid, 'Your ' || case _table when 'reels' then 'reel' else 'post' end || ' was removed: ' || why || '. You can appeal.');
  return aid;
end $$;
revoke all on function public.remove_content(text, uuid, text) from public, anon;
grant execute on function public.remove_content(text, uuid, text) to authenticated;

create or replace function public.submit_appeal(_kind text, _action uuid, _message text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); msg text := btrim(coalesce(_message, '')); b record; a record; rid uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if char_length(msg) < 10 or char_length(msg) > 1000 then raise exception 'Tell us what happened in 10 to 1000 characters' using errcode = '22023'; end if;
  if _kind = 'ban' then
    select * into b from public.user_bans where user_id = me and (expires_at is null or expires_at > now());
    if not found then raise exception 'Your account isn''t suspended' using errcode = '22023'; end if;
    if exists (select 1 from public.appeals where user_id = me and kind = 'ban' and created_at >= b.banned_at) then
      raise exception 'You already appealed this suspension' using errcode = '23505';
    end if;
    insert into public.appeals (user_id, kind, message) values (me, 'ban', msg) returning id into rid;
  elsif _kind = 'removal' then
    select * into a from public.moderation_actions where id = _action and user_id = me;
    if not found then raise exception 'That isn''t yours to appeal' using errcode = '42501'; end if;
    if a.restored then raise exception 'This was already put back' using errcode = '22023'; end if;
    if a.created_at < now() - interval '30 days' then raise exception 'Appeals close 30 days after a removal' using errcode = '22023'; end if;
    if exists (select 1 from public.appeals where action_id = _action) then raise exception 'You already appealed this' using errcode = '23505'; end if;
    insert into public.appeals (user_id, kind, action_id, message) values (me, 'removal', _action, msg) returning id into rid;
  else
    raise exception 'Unknown appeal' using errcode = '22023';
  end if;
  return rid;
end $$;
revoke all on function public.submit_appeal(text, uuid, text) from public, anon;
grant execute on function public.submit_appeal(text, uuid, text) to authenticated;

create or replace function public.decide_appeal(_id uuid, _reverse boolean, _reply text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); ap public.appeals; act public.moderation_actions; why text := nullif(btrim(coalesce(_reply, '')), ''); note text := '';
begin
  if not public._is_staff(me) then raise exception 'Staff only' using errcode = '42501'; end if;
  select * into ap from public.appeals where id = _id and status = 'open' for update;
  if not found then raise exception 'This appeal was already decided' using errcode = '22023'; end if;
  if why is null or char_length(why) < 3 then raise exception 'Write a short reply' using errcode = '22023'; end if;
  why := left(why, 500);
  if _reverse then
    if ap.kind = 'ban' then
      delete from public.user_bans where user_id = ap.user_id;
    else
      select * into act from public.moderation_actions where id = ap.action_id for update;
      begin
        execute format('insert into public.%I select (jsonb_populate_record(null::public.%I, $1)).*', act.source_table, act.source_table) using act.snapshot;
        update public.moderation_actions set restored = true where id = act.id;
      exception when others then
        note := ' (It couldn''t be put back automatically; an admin will restore it.)';
      end;
    end if;
  end if;
  update public.appeals set status = case when _reverse then 'reversed' else 'upheld' end, reply = why, decided_by = me, decided_at = now() where id = _id;
  perform public._notify_moderation(ap.user_id, me, _id, case when _reverse then 'Your appeal was accepted. ' else 'Your appeal was reviewed and the decision stands. ' end || why || note);
  return note;
end $$;
revoke all on function public.decide_appeal(uuid, boolean, text) from public, anon;
grant execute on function public.decide_appeal(uuid, boolean, text) to authenticated;

-- ================================================================== 2. tag approval
alter table public.user_settings add column if not exists approve_tags boolean not null default false;
alter table public.post_tags add column if not exists approved boolean not null default true;

create or replace function public._tag_needs_approval() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.approved := not coalesce((select s.approve_tags from public.user_settings s where s.user_id = new.user_id), false);
  return new;
end $$;
revoke all on function public._tag_needs_approval() from public, anon, authenticated;
drop trigger if exists post_tags_approval on public.post_tags;
create trigger post_tags_approval before insert on public.post_tags for each row execute function public._tag_needs_approval();

-- A tag waiting for approval is only visible to the tagged person and the person who tagged them.
drop policy if exists "Restrict: pending tags are private" on public.post_tags;
create policy "Restrict: pending tags are private" on public.post_tags as restrictive for select to authenticated
  using (approved or user_id = auth.uid() or exists (select 1 from public.posts p where p.id = post_tags.post_id and p.user_id = auth.uid()));

create or replace function public.approve_tag(_post uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  update public.post_tags set approved = true where post_id = _post and user_id = auth.uid();
end $$;
revoke all on function public.approve_tag(uuid) from public, anon;
grant execute on function public.approve_tag(uuid) to authenticated;

-- ================================================================== 3. rate limits
create table if not exists public.rate_hits (
  user_id uuid not null,
  key text not null,
  at timestamptz not null default now()
);
create index if not exists rate_hits_lookup on public.rate_hits (user_id, key, at desc);
alter table public.rate_hits enable row level security;
revoke all on public.rate_hits from anon, authenticated;

-- Counts this action for the signed-in person and refuses it when they've done it too often. Actions with no signed-in
-- person (the app's own server code) are never limited.
create or replace function public._rate_gate(_key text, _max integer, _seconds integer) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n integer;
begin
  if me is null then return; end if;
  select count(*) into n from public.rate_hits where user_id = me and key = _key and at > now() - make_interval(secs => _seconds);
  if n >= _max then raise exception 'You''re doing that too fast. Try again in a minute.' using errcode = '53400'; end if;
  insert into public.rate_hits (user_id, key) values (me, _key);
  if random() < 0.02 then delete from public.rate_hits where at < now() - interval '1 day'; end if;
end $$;
revoke all on function public._rate_gate(text, integer, integer) from public, anon, authenticated;

create or replace function public._limit_messages() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public._rate_gate('message', 60, 60); return new; end $$;
create or replace function public._limit_reports() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public._rate_gate('report', 20, 3600); return new; end $$;
create or replace function public._limit_follows() returns trigger language plpgsql security definer set search_path = public as $$
begin perform public._rate_gate('follow', 200, 3600); return new; end $$;
revoke all on function public._limit_messages(), public._limit_reports(), public._limit_follows() from public, anon, authenticated;

drop trigger if exists messages_rate_limit on public.messages;
create trigger messages_rate_limit before insert on public.messages for each row execute function public._limit_messages();
drop trigger if exists reports_rate_limit on public.reports;
create trigger reports_rate_limit before insert on public.reports for each row execute function public._limit_reports();
drop trigger if exists follows_rate_limit on public.follows;
create trigger follows_rate_limit before insert on public.follows for each row execute function public._limit_follows();
