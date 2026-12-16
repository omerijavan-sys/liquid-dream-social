-- Friend Map (opt-in only). Nothing is shared until a person turns it on, picks who can see them and picks an expiry.
-- Locations are rounded to 2 decimals (about 1 km) on the server, so exact coordinates are never stored.
-- Only accounts with a recorded birth date showing 18 or older can share (no birth date means no sharing). Expired, ghosted or stopped sharing deletes the stored location.

create table if not exists public.map_sharing (
  user_id uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  ghost boolean not null default false,
  expires_at timestamptz,
  lat numeric(5,2) check (lat is null or lat between -90 and 90),
  lng numeric(5,2) check (lng is null or lng between -180 and 180),
  updated_at timestamptz not null default now()
);

create table if not exists public.map_viewers (
  owner_id uuid not null references auth.users(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, viewer_id),
  check (owner_id <> viewer_id)
);
create index if not exists map_viewers_viewer on public.map_viewers (viewer_id);

alter table public.map_sharing enable row level security;
alter table public.map_viewers enable row level security;
revoke all on public.map_sharing, public.map_viewers from anon, authenticated;
grant select on public.map_sharing, public.map_viewers to authenticated;

-- People can read their own row and their own list. Every write goes through the functions below.
drop policy if exists "Own map sharing: read" on public.map_sharing;
create policy "Own map sharing: read" on public.map_sharing for select to authenticated using (user_id = auth.uid());
drop policy if exists "Own map viewers: read" on public.map_viewers;
create policy "Own map viewers: read" on public.map_viewers for select to authenticated using (owner_id = auth.uid());

-- ---------------------------------------------------------------- notification type
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'follow','like','comment','mention','message','reel_like','follow_request','follow_accept',
  'collab','collab_accept','sticker','map_share'
]));

-- ---------------------------------------------------------------- helpers
-- Deletes stored locations that have expired. Runs lazily whenever the map is used.
create or replace function public._purge_map_locations() returns void
language sql security definer set search_path = public as $$
  update public.map_sharing set enabled = false, lat = null, lng = null
  where (expires_at is not null and expires_at <= now()) and (enabled or lat is not null)
$$;
revoke all on function public._purge_map_locations() from public, anon, authenticated;

create or replace function public.start_map_sharing(_hours integer) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); _exp timestamptz;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if _hours is null or _hours not in (1, 8, 24) then raise exception 'Pick 1, 8 or 24 hours' using errcode = '22023'; end if;
  if not public._is_adult(me) then raise exception 'Friend Map is for adults (18+). Add your date of birth in Settings first.' using errcode = '42501'; end if;
  if not exists (select 1 from public.map_viewers where owner_id = me) then
    raise exception 'Pick at least one person to share with first' using errcode = '22023';
  end if;
  _exp := now() + make_interval(hours => _hours);
  insert into public.map_sharing (user_id, enabled, ghost, expires_at, lat, lng, updated_at)
  values (me, true, false, _exp, null, null, now())
  on conflict (user_id) do update set enabled = true, ghost = false, expires_at = _exp, lat = null, lng = null, updated_at = now();
  return _exp;
end $$;

create or replace function public.update_my_location(_lat double precision, _lng double precision) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); s public.map_sharing;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  perform public._purge_map_locations();
  if _lat is null or _lng is null or _lat in ('NaN','Infinity','-Infinity') or _lng in ('NaN','Infinity','-Infinity')
     or _lat not between -90 and 90 or _lng not between -180 and 180 then
    raise exception 'That location is not valid' using errcode = '22023';
  end if;
  if not public._is_adult(me) then raise exception 'Friend Map is for adults (18+). Add your date of birth in Settings first.' using errcode = '42501'; end if;
  select * into s from public.map_sharing where user_id = me;
  if not found or not s.enabled or s.ghost or s.expires_at is null or s.expires_at <= now() then
    raise exception 'Location sharing is off' using errcode = '42501';
  end if;
  update public.map_sharing set lat = round(_lat::numeric, 2), lng = round(_lng::numeric, 2), updated_at = now() where user_id = me;
end $$;

create or replace function public.set_map_ghost(_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if _on then
    update public.map_sharing set ghost = true, lat = null, lng = null, updated_at = now() where user_id = me;
  else
    update public.map_sharing set ghost = false, updated_at = now() where user_id = me;
  end if;
end $$;

-- Stop sharing and wipe the stored location. The list of people stays so turning it on again is quick.
create or replace function public.stop_map_sharing() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  delete from public.map_sharing where user_id = auth.uid();
end $$;

-- Replaces the list of people who can see you. People you add get a notice, so nobody is tracked silently.
create or replace function public.set_map_viewers(_viewers uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v uuid; ids uuid[];
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not public._is_adult(me) then raise exception 'Friend Map is for adults (18+). Add your date of birth in Settings first.' using errcode = '42501'; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(_viewers, '{}')) x where x is not null and x <> me;
  if cardinality(ids) > 50 then raise exception 'You can share with up to 50 people' using errcode = '22023'; end if;
  -- only people you follow or who follow you, and nobody blocked either way
  select coalesce(array_agg(x), '{}') into ids from unnest(ids) x
   where (exists (select 1 from public.follows f where (f.follower_id = me and f.following_id = x) or (f.follower_id = x and f.following_id = me)))
     and not exists (select 1 from public.user_blocks b where (b.blocker_id = me and b.blocked_id = x) or (b.blocker_id = x and b.blocked_id = me));
  delete from public.map_viewers where owner_id = me and viewer_id <> all (ids);
  foreach v in array ids loop
    insert into public.map_viewers (owner_id, viewer_id) values (me, v) on conflict do nothing;
    if found then
      begin
        insert into public.notifications (user_id, actor_id, type, ref_id, body)
        values (v, me, 'map_share', gen_random_uuid(), 'can share their location with you on the Friend Map.');
      exception when others then null;   -- an alert failing never blocks the change
      end;
    end if;
  end loop;
end $$;

create or replace function public.my_map_state() returns table (enabled boolean, ghost boolean, expires_at timestamptz, viewers uuid[])
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  perform public._purge_map_locations();
  return query select coalesce(s.enabled, false), coalesce(s.ghost, false), s.expires_at,
    coalesce((select array_agg(m.viewer_id) from public.map_viewers m where m.owner_id = me), '{}')
  from (select 1) d left join public.map_sharing s on s.user_id = me;
end $$;

-- Only people who chose to share with the caller, still sharing, not ghosted, not expired and not blocked.
create or replace function public.friend_map_feed() returns table (user_id uuid, lat numeric, lng numeric, updated_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  perform public._purge_map_locations();
  return query
    select s.user_id, s.lat, s.lng, s.updated_at, s.expires_at
    from public.map_viewers m join public.map_sharing s on s.user_id = m.owner_id
    where m.viewer_id = me and s.enabled and not s.ghost and s.lat is not null and s.lng is not null
      and s.expires_at > now() and public._is_adult(s.user_id)
      and not exists (select 1 from public.user_blocks b where (b.blocker_id = me and b.blocked_id = s.user_id) or (b.blocker_id = s.user_id and b.blocked_id = me))
    order by s.updated_at desc;
end $$;

revoke all on function public.start_map_sharing(integer), public.update_my_location(double precision, double precision),
  public.set_map_ghost(boolean), public.stop_map_sharing(), public.set_map_viewers(uuid[]),
  public.my_map_state(), public.friend_map_feed() from public, anon;
grant execute on function public.start_map_sharing(integer), public.update_my_location(double precision, double precision),
  public.set_map_ghost(boolean), public.stop_map_sharing(), public.set_map_viewers(uuid[]),
  public.my_map_state(), public.friend_map_feed() to authenticated;
