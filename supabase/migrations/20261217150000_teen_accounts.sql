-- Teen accounts with parent supervision.
--  * Date of birth lives in its own table that only its owner can read (profiles is readable by everyone).
--  * Sign-up is refused under 13. Under 18 counts as a teen and gets protective defaults.
--  * A teen invites a parent (an adult account). Only a linked parent can change the teen's controls.
--  * Parents can see who a teen follows and blocks, never their messages.

-- ------------------------------------------------------------------ age
create table if not exists public.user_birthdates (
  user_id uuid primary key references auth.users(id) on delete cascade,
  date_of_birth date not null,
  created_at timestamptz not null default now()
);
alter table public.user_birthdates enable row level security;
drop policy if exists "Own birthdate" on public.user_birthdates;
create policy "Own birthdate" on public.user_birthdates for select to authenticated using (user_id = auth.uid());
-- No insert/update/delete policies: it can only be set by sign-up or set_my_date_of_birth().

create or replace function public._safe_date(_t text) returns date language plpgsql immutable as $$
begin
  if _t is null or _t !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return _t::date;
exception when others then return null;
end $$;

create or replace function public._age_years(_dob date) returns integer language sql stable as $$
  select extract(year from age(current_date, _dob))::integer
$$;

create or replace function public.is_teen(_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public._age_years(date_of_birth) < 18 from public.user_birthdates where user_id = _uid), false)
$$;

create or replace function public._is_adult(_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select public._age_years(date_of_birth) >= 18 from public.user_birthdates where user_id = _uid), false)
$$;

-- ------------------------------------------------------------------ supervision tables
create table if not exists public.teen_controls (
  teen_id uuid primary key references auth.users(id) on delete cascade,
  daily_limit_minutes integer not null default 0 check (daily_limit_minutes between 0 and 1440),
  quiet_on boolean not null default false,
  quiet_from time not null default '22:00',
  quiet_to time not null default '07:00',
  dm_policy text not null default 'following' check (dm_policy in ('following', 'none')),
  content_level text not null default 'less' check (content_level in ('less', 'standard')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
create table if not exists public.parent_links (
  teen_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (teen_id, parent_id),
  check (teen_id <> parent_id)
);
create index if not exists parent_links_parent_idx on public.parent_links (parent_id);
create table if not exists public.parent_invites (
  code_hash text primary key,
  teen_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);
create table if not exists public.parent_invite_attempts (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
alter table public.teen_controls enable row level security;
alter table public.parent_links enable row level security;
alter table public.parent_invites enable row level security;          -- no policies: reachable only through the functions below
alter table public.parent_invite_attempts enable row level security;  -- same

drop policy if exists "Teen or parent reads controls" on public.teen_controls;
create policy "Teen or parent reads controls" on public.teen_controls for select to authenticated
  using (teen_id = auth.uid() or exists (select 1 from public.parent_links l where l.teen_id = teen_controls.teen_id and l.parent_id = auth.uid()));
drop policy if exists "Teen or parent reads links" on public.parent_links;
create policy "Teen or parent reads links" on public.parent_links for select to authenticated
  using (teen_id = auth.uid() or parent_id = auth.uid());

-- Teens start protected: a private profile and the strictest controls. Only a linked parent can loosen them.
create or replace function public._apply_teen_defaults(_uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.teen_controls (teen_id) values (_uid) on conflict (teen_id) do nothing;
  update public.profiles set is_private = true where user_id = _uid and is_private is not true;
end $$;

-- A teen's profile stays private.
create or replace function public._teen_stays_private() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_private is not true and public.is_teen(new.user_id) then new.is_private := true; end if;
  return new;
end $$;
drop trigger if exists teen_stays_private on public.profiles;
create trigger teen_stays_private before update of is_private on public.profiles for each row execute function public._teen_stays_private();

-- ------------------------------------------------------------------ sign-up: age gate
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare dob date := public._safe_date(NEW.raw_user_meta_data->>'date_of_birth');
begin
  if dob is not null and (dob > current_date or public._age_years(dob) < 13) then
    raise exception 'You must be at least 13 to join Primegram' using errcode = 'P0001';
  end if;
  insert into public.profiles (user_id, display_name, username)
  values (NEW.id, COALESCE(NEW.raw_user_meta_data->>'full_name', 'User'), LOWER(REPLACE(COALESCE(NEW.raw_user_meta_data->>'full_name', 'user_' || LEFT(NEW.id::text, 8)), ' ', '_')));
  if dob is not null then
    insert into public.user_birthdates (user_id, date_of_birth) values (NEW.id, dob);
    if public._age_years(dob) < 18 then perform public._apply_teen_defaults(NEW.id); end if;
  end if;
  begin
    if coalesce(NEW.raw_user_meta_data->>'ref', '') <> '' then
      perform public._apply_referral(NEW.id, NEW.raw_user_meta_data->>'ref', interval '1 day');
    end if;
  exception when others then null;   -- a bad code must never block sign-up
  end;
  return NEW;
end $$;

-- Existing accounts: keep the birth date they gave at sign-up, and protect those who are teens.
insert into public.user_birthdates (user_id, date_of_birth)
select u.id, public._safe_date(u.raw_user_meta_data->>'date_of_birth')
from auth.users u
where public._safe_date(u.raw_user_meta_data->>'date_of_birth') is not null
  and public._safe_date(u.raw_user_meta_data->>'date_of_birth') <= current_date
  and exists (select 1 from public.profiles p where p.user_id = u.id)
on conflict (user_id) do nothing;
select public._apply_teen_defaults(b.user_id) from public.user_birthdates b where public._age_years(b.date_of_birth) < 18;

-- One-time: accounts with no birth date (e.g. signed up with Google) add it once; it can't be changed afterwards.
create or replace function public.set_my_date_of_birth(_dob date) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if _dob is null or _dob > current_date or _dob < date '1900-01-01' then raise exception 'Enter a valid date of birth' using errcode = '22023'; end if;
  if public._age_years(_dob) < 13 then raise exception 'You must be at least 13 to use Primegram' using errcode = 'P0001'; end if;
  if exists (select 1 from public.user_birthdates where user_id = me) then raise exception 'Your date of birth is already set' using errcode = '22023'; end if;
  insert into public.user_birthdates (user_id, date_of_birth) values (me, _dob);
  if public._age_years(_dob) < 18 then perform public._apply_teen_defaults(me); end if;
end $$;

-- What the app needs to know about the signed-in person, without exposing the date itself.
create or replace function public.my_age_status() returns table (has_dob boolean, is_teen boolean, is_adult boolean)
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_birthdates where user_id = auth.uid()), public.is_teen(auth.uid()), public._is_adult(auth.uid())
$$;

-- ------------------------------------------------------------------ linking a parent
create or replace function public.create_parent_invite() returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); code text;
begin
  if me is null or not public.is_teen(me) then raise exception 'Only teen accounts can invite a parent' using errcode = '42501'; end if;
  if (select count(*) from public.parent_links where teen_id = me) >= 2 then raise exception 'You already have two parents linked' using errcode = '22023'; end if;
  delete from public.parent_invites where teen_id = me and used_at is null;
  code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12));
  insert into public.parent_invites (code_hash, teen_id, expires_at)
    values (encode(sha256(convert_to(code, 'utf8')), 'hex'), me, now() + interval '48 hours');
  return code;
end $$;

create or replace function public.accept_parent_invite(_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); inv public.parent_invites%rowtype; clean text := upper(regexp_replace(coalesce(_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not public._is_adult(me) then raise exception 'Only an adult account can supervise a teen. Add your date of birth first.' using errcode = '42501'; end if;
  delete from public.parent_invite_attempts where at < now() - interval '1 hour';
  if (select count(*) from public.parent_invite_attempts where user_id = me) >= 10 then raise exception 'Too many tries. Wait an hour.' using errcode = '53400'; end if;
  select * into inv from public.parent_invites where code_hash = encode(sha256(convert_to(clean, 'utf8')), 'hex');
  if not found or inv.used_at is not null or inv.expires_at < now() or inv.teen_id = me then
    -- Return instead of raising: an exception would roll the attempt back and the limit would never count it.
    insert into public.parent_invite_attempts (user_id) values (me);
    return null;
  end if;
  if (select count(*) from public.parent_links where teen_id = inv.teen_id) >= 2 then raise exception 'This teen already has two parents linked' using errcode = '22023'; end if;
  insert into public.parent_links (teen_id, parent_id) values (inv.teen_id, me) on conflict do nothing;
  update public.parent_invites set used_at = now() where code_hash = inv.code_hash;
  perform public._apply_teen_defaults(inv.teen_id);
  return inv.teen_id;
end $$;

-- Only a parent can end supervision.
create or replace function public.end_supervision(_teen uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from public.parent_links where teen_id = _teen and parent_id = auth.uid();
  if not found then raise exception 'You don''t supervise this account' using errcode = '42501'; end if;
end $$;

create or replace function public._is_parent_of(_parent uuid, _teen uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.parent_links where parent_id = _parent and teen_id = _teen)
$$;

create or replace function public.set_teen_controls(_teen uuid, _daily_limit integer, _quiet_on boolean, _quiet_from time, _quiet_to time, _dm_policy text, _content_level text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public._is_parent_of(auth.uid(), _teen) then raise exception 'You don''t supervise this account' using errcode = '42501'; end if;
  if _daily_limit not between 0 and 1440 or _dm_policy not in ('following', 'none') or _content_level not in ('less', 'standard') then
    raise exception 'Invalid setting' using errcode = '22023';
  end if;
  insert into public.teen_controls (teen_id, daily_limit_minutes, quiet_on, quiet_from, quiet_to, dm_policy, content_level, updated_by, updated_at)
    values (_teen, _daily_limit, coalesce(_quiet_on, false), coalesce(_quiet_from, '22:00'), coalesce(_quiet_to, '07:00'), _dm_policy, _content_level, auth.uid(), now())
  on conflict (teen_id) do update set daily_limit_minutes = excluded.daily_limit_minutes, quiet_on = excluded.quiet_on, quiet_from = excluded.quiet_from,
    quiet_to = excluded.quiet_to, dm_policy = excluded.dm_policy, content_level = excluded.content_level, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
end $$;

-- Who a supervised teen follows and has blocked. Never messages.
create or replace function public.teen_follow_overview(_teen uuid) returns table (kind text, user_id uuid, username text, display_name text, avatar_url text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public._is_parent_of(auth.uid(), _teen) then raise exception 'You don''t supervise this account' using errcode = '42501'; end if;
  return query
    (select 'following'::text, f.following_id, p.username, p.display_name, p.avatar_url from public.follows f join public.profiles p on p.user_id = f.following_id where f.follower_id = _teen limit 500)
    union all
    (select 'blocked'::text, b.blocked_id, p.username, p.display_name, p.avatar_url from public.user_blocks b join public.profiles p on p.user_id = b.blocked_id where b.blocker_id = _teen limit 500);
end $$;

-- ------------------------------------------------------------------ messages to a teen
create or replace function public._teen_dm_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare pol text;
begin
  if new.sender_id = new.receiver_id or not public.is_teen(new.receiver_id) then return new; end if;
  if public._is_parent_of(new.sender_id, new.receiver_id) then return new; end if;
  select dm_policy into pol from public.teen_controls where teen_id = new.receiver_id;
  pol := coalesce(pol, 'following');
  if pol = 'none' or not exists (select 1 from public.follows f where f.follower_id = new.receiver_id and f.following_id = new.sender_id) then
    raise exception 'This person only gets messages from people they follow' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists teen_dm_guard on public.messages;
create trigger teen_dm_guard before insert on public.messages for each row execute function public._teen_dm_guard();

-- ------------------------------------------------------------------ grants
revoke all on function public.create_parent_invite(), public.accept_parent_invite(text), public.end_supervision(uuid),
  public.set_teen_controls(uuid, integer, boolean, time, time, text, text), public.teen_follow_overview(uuid),
  public.set_my_date_of_birth(date), public.my_age_status(), public.is_teen(uuid), public._is_adult(uuid), public._is_parent_of(uuid, uuid),
  public._apply_teen_defaults(uuid) from public, anon, authenticated;
grant execute on function public.create_parent_invite(), public.accept_parent_invite(text), public.end_supervision(uuid),
  public.set_teen_controls(uuid, integer, boolean, time, time, text, text), public.teen_follow_overview(uuid),
  public.set_my_date_of_birth(date), public.my_age_status() to authenticated;
