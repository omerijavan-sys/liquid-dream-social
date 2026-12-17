-- Measurement: feature flags (switch a feature off, or roll it out to a share of people) and admin-only usage reports
-- built from the app's own event log (client_events). Nothing here sends data to anyone else.
--
-- * A flag is on for a person when it is enabled and their steady bucket (0-99, from the flag name and their id) is
--   below the rollout percent. The same person always lands in the same bucket, so rolling out from 10% to 50% only adds
--   people.
-- * Reports leave out teen accounts (the app doesn't log events for them either).

create table if not exists public.feature_flags (
  key text primary key check (key ~ '^[a-z0-9_]{2,40}$'),
  description text not null default '' check (char_length(description) <= 200),
  enabled boolean not null default false,
  rollout integer not null default 100 check (rollout between 0 and 100),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);
alter table public.feature_flags enable row level security;
revoke all on public.feature_flags from anon, authenticated;
grant select on public.feature_flags to anon, authenticated;
drop policy if exists "Flags are public" on public.feature_flags;
create policy "Flags are public" on public.feature_flags for select to anon, authenticated using (true);
-- No write policies: only set_flag / delete_flag below, for full admins.

create or replace function public._flag_bucket(_key text, _uid uuid) returns integer
language sql immutable as $$
  select (('x' || substr(md5(_key || ':' || coalesce(_uid::text, '')), 1, 7))::bit(28)::int) % 100
$$;
revoke all on function public._flag_bucket(text, uuid) from public, anon, authenticated;

create or replace function public._flag_on(_key text, _uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select f.enabled and (f.rollout >= 100 or (_uid is not null and public._flag_bucket(f.key, _uid) < f.rollout))
                     from public.feature_flags f where f.key = _key), false)
$$;
revoke all on function public._flag_on(text, uuid) from public, anon, authenticated;

-- Every flag, as it applies to the signed-in person (or to a visitor with no account).
create or replace function public.my_flags() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_object_agg(f.key, public._flag_on(f.key, auth.uid())), '{}'::jsonb) from public.feature_flags f
$$;
revoke all on function public.my_flags() from public;
grant execute on function public.my_flags() to anon, authenticated;

create or replace function public.set_flag(_key text, _enabled boolean, _rollout integer, _description text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only' using errcode = '42501'; end if;
  if _key is null or _key !~ '^[a-z0-9_]{2,40}$' then raise exception 'Use 2 to 40 lowercase letters, numbers or underscores' using errcode = '22023'; end if;
  if _rollout is null or _rollout < 0 or _rollout > 100 then raise exception 'Rollout is 0 to 100' using errcode = '22023'; end if;
  insert into public.feature_flags (key, description, enabled, rollout, updated_by, updated_at)
  values (_key, left(coalesce(_description, ''), 200), coalesce(_enabled, false), _rollout, auth.uid(), now())
  on conflict (key) do update set enabled = excluded.enabled, rollout = excluded.rollout, updated_by = auth.uid(), updated_at = now(),
    description = case when nullif(btrim(coalesce(_description, '')), '') is null then public.feature_flags.description else excluded.description end;
end $$;
revoke all on function public.set_flag(text, boolean, integer, text) from public, anon;
grant execute on function public.set_flag(text, boolean, integer, text) to authenticated;

create or replace function public.delete_flag(_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only' using errcode = '42501'; end if;
  delete from public.feature_flags where key = _key;
end $$;
revoke all on function public.delete_flag(text) from public, anon;
grant execute on function public.delete_flag(text) to authenticated;

create index if not exists client_events_name_idx on public.client_events (name, created_at desc);
create index if not exists client_events_user_idx on public.client_events (user_id, created_at desc) where user_id is not null;

-- How often each logged event happened, and how many different signed-in people did it.
create or replace function public.feature_usage(_days integer default 30)
returns table (name text, events bigint, users bigint, last_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
declare d integer := least(greatest(coalesce(_days, 30), 1), 90);
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only' using errcode = '42501'; end if;
  return query
    select e.name, count(*)::bigint, count(distinct e.user_id)::bigint, max(e.created_at)
      from public.client_events e
     where e.kind = 'event' and e.created_at >= now() - make_interval(days => d)
       and not exists (select 1 from public.user_birthdates b where b.user_id = e.user_id and b.date_of_birth > current_date - interval '18 years')
     group by e.name
     order by count(*) desc
     limit 300;
end $$;
revoke all on function public.feature_usage(integer) from public, anon;
grant execute on function public.feature_usage(integer) to authenticated;

-- Does the flag change behaviour? Of the people active in the period, how many did the event, with the flag on vs off.
create or replace function public.flag_effect(_flag text, _event text, _days integer default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d integer := least(greatest(coalesce(_days, 30), 1), 90); r jsonb;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only' using errcode = '42501'; end if;
  if not exists (select 1 from public.feature_flags where key = _flag) then raise exception 'No such flag' using errcode = '22023'; end if;
  with active as (
    select e.user_id, bool_or(e.kind = 'event' and e.name = _event) as did
      from public.client_events e
     where e.user_id is not null and e.created_at >= now() - make_interval(days => d)
       and not exists (select 1 from public.user_birthdates b where b.user_id = e.user_id and b.date_of_birth > current_date - interval '18 years')
     group by e.user_id
  ), tagged as (select user_id, did, public._flag_on(_flag, user_id) as on_ from active)
  select jsonb_build_object(
    'on_active', count(*) filter (where on_), 'on_did', count(*) filter (where on_ and did),
    'off_active', count(*) filter (where not on_), 'off_did', count(*) filter (where not on_ and did)) into r from tagged;
  return r;
end $$;
revoke all on function public.flag_effect(text, text, integer) from public, anon;
grant execute on function public.flag_effect(text, text, integer) to authenticated;

-- Kill switches for the two newest features, on for everyone until someone turns them down.
insert into public.feature_flags (key, description, enabled, rollout) values
  ('find_friends', 'Find friends from contacts', true, 100),
  ('insights', 'Creator insights page', true, 100)
on conflict (key) do nothing;
