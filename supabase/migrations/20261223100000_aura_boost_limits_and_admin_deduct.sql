-- Aura boost limits and admin Aura deductions.
--
-- 1. Boost Aura (buying an Aura pack with Prime Coins) is limited per person:
--      * Ultra (Premium level 4: Ultra plan, black or all-access badge, official accounts, admins): one pack every 7 days,
--      * everyone else: one pack every 30 days.
--    The window rolls from the last pack bought, so the next boost opens exactly 7 or 30 days after the last one.
--    Post boosts (Boost post) are a separate feature and are not limited here.
-- 2. Full admins (role admin, not minor admins) can deduct Aura from any account, with a reason.
--    Every deduction is a row in aura_adjustments (who, how much, why, when) and is also written to security_audit_log.

-- 1. Boost limits -------------------------------------------------------------------------------------------------

-- How long a person waits between Aura boosts. Change the intervals here to tune them.
create or replace function public.aura_boost_period(_uid uuid)
returns interval language sql stable security definer set search_path to 'public' as $$
  select case when public.premium_level_of(_uid) >= 4 then interval '7 days' else interval '30 days' end
$$;
revoke execute on function public.aura_boost_period(uuid) from public, anon, authenticated;

-- When a person can boost next (null = now).
create or replace function public._aura_next_boost_at(_uid uuid)
returns timestamptz language sql stable security definer set search_path to 'public' as $$
  select case when max(ap.created_at) + public.aura_boost_period(_uid) > now()
              then max(ap.created_at) + public.aura_boost_period(_uid) end
  from public.aura_purchases ap where ap.user_id = _uid
$$;
revoke execute on function public._aura_next_boost_at(uuid) from public, anon, authenticated;

-- For the app: can I boost now, and if not, when.
create or replace function public.aura_boost_status()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _next timestamptz; _ultra boolean;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  _ultra := public.premium_level_of(_uid) >= 4;
  _next := public._aura_next_boost_at(_uid);
  return jsonb_build_object(
    'can_boost', _next is null,
    'next_at', _next,
    'last_at', (select max(created_at) from public.aura_purchases where user_id = _uid),
    'ultra', _ultra,
    'period_days', extract(day from public.aura_boost_period(_uid))::int
  );
end $$;
revoke execute on function public.aura_boost_status() from public, anon;
grant execute on function public.aura_boost_status() to authenticated;

-- Buy a pack: same as before, plus the limit. A per-person lock stops two taps at once from both getting through.
create or replace function public.buy_aura_pack(_pack text)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _points int; _price numeric; _name text; _next timestamptz;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  select points, price_kes, name into _points, _price, _name from aura_packs where id = _pack and active;
  if _points is null then raise exception 'Unknown Aura pack'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_uid::text || ':aura_boost', 0));
  _next := public._aura_next_boost_at(_uid);
  if _next is not null then
    raise exception 'Aura boost limit reached. Next boost: %', to_char(_next at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
      using errcode = 'P0001', hint = 'aura_boost_limit';
  end if;
  perform public._wallet_spend(_uid, _price, 'Aura pack: ' || _name);
  -- _wallet_spend charges admins nothing, so record their packs as free to keep revenue honest.
  insert into aura_purchases (user_id, pack_id, points, price)
    values (_uid, _pack, _points, case when public.has_role(_uid, 'admin') then 0 else _price end);
  return _points;
end $$;
revoke execute on function public.buy_aura_pack(text) from public, anon;
grant execute on function public.buy_aura_pack(text) to authenticated;

-- 2. Admin deductions ---------------------------------------------------------------------------------------------

create table if not exists public.aura_adjustments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  points integer not null check (points <> 0),   -- negative = deducted
  reason text not null,
  admin_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_aura_adjustments_user_id on public.aura_adjustments (user_id, created_at desc);
create index if not exists idx_aura_adjustments_admin_id on public.aura_adjustments (admin_id);
alter table public.aura_adjustments enable row level security;
-- Full admins can read the log. Nobody writes rows directly: admin_deduct_aura() does.
drop policy if exists "Admins read aura adjustments" on public.aura_adjustments;
create policy "Admins read aura adjustments" on public.aura_adjustments for select to authenticated
  using (public.has_role((select auth.uid()), 'admin'));

-- Aura = real engagement + bought Aura + admin adjustments, never below 0.
create or replace function public.aura_scores() returns table(user_id uuid, aura bigint)
language sql stable security definer set search_path = '' as $$
  with t as (select id from public._aura_trusted_users()),
  parts as (
    select p.user_id u, count(*) * 5 a
      from public.post_likes l join public.posts p on p.id = l.post_id join t on t.id = l.user_id
      where l.user_id <> p.user_id group by 1
    union all
    select p.user_id, count(*)
      from public.post_viewers v join public.posts p on p.id = v.post_id join t on t.id = v.viewer_id
      where v.viewer_id <> p.user_id group by 1
    union all
    select p.user_id, count(distinct (c.post_id, c.user_id)) * 10
      from public.post_comments c join public.posts p on p.id = c.post_id join t on t.id = c.user_id
      where c.user_id <> p.user_id group by 1
    union all
    select r.user_id, count(*) * 6
      from public.reel_likes l join public.reels r on r.id = l.reel_id join t on t.id = l.user_id
      where l.user_id <> r.user_id and r.source_post_id is null group by 1
    union all
    select r.user_id, count(*)
      from public.reel_viewers v join public.reels r on r.id = v.reel_id join t on t.id = v.viewer_id
      where v.viewer_id <> r.user_id and r.source_post_id is null group by 1
    union all
    select r.user_id, count(distinct (c.reel_id, c.user_id)) * 10
      from public.reel_comments c join public.reels r on r.id = c.reel_id join t on t.id = c.user_id
      where c.user_id <> r.user_id and r.source_post_id is null group by 1
    union all
    select ap.user_id, sum(ap.points)::bigint from public.aura_purchases ap group by 1
    union all
    select aa.user_id, sum(aa.points)::bigint from public.aura_adjustments aa group by 1
  ) select u, greatest(sum(a), 0)::bigint from parts group by u $$;
revoke execute on function public.aura_scores() from public, anon, authenticated;

-- Deduct Aura from one account. Full admins only. Deducts at most what the account has, and returns its new Aura.
create or replace function public.admin_deduct_aura(_user uuid, _points integer, _reason text)
returns bigint language plpgsql security definer set search_path to 'public' as $$
declare _me uuid := auth.uid(); _have bigint; _take int; _why text := btrim(coalesce(_reason, ''));
begin
  if _me is null or not public.has_role(_me, 'admin') then raise exception 'Admins only'; end if;
  if not exists (select 1 from public.profiles where user_id = _user) then raise exception 'No such user'; end if;
  if _points is null or _points < 1 then raise exception 'Enter how many Aura points to deduct'; end if;
  if length(_why) < 3 then raise exception 'Give a reason for the deduction'; end if;
  perform pg_advisory_xact_lock(hashtextextended(_user::text || ':aura_adjust', 0));
  select coalesce((select s.aura from public.aura_scores() s where s.user_id = _user), 0) into _have;
  if _have <= 0 then raise exception 'This account has no Aura to deduct'; end if;
  _take := least(_points::bigint, _have)::int;
  insert into public.aura_adjustments (user_id, points, reason, admin_id) values (_user, -_take, left(_why, 500), _me);
  begin
    insert into public.security_audit_log (user_id, category, event, details)
      values (_me, 'admin', 'aura_deducted', jsonb_build_object('target', _user, 'points', _take, 'requested', _points, 'reason', left(_why, 500)));
  exception when others then null; -- the aura_adjustments row is the record; never block on the extra audit row
  end;
  return _have - _take;
end $$;
revoke execute on function public.admin_deduct_aura(uuid, integer, text) from public, anon;
grant execute on function public.admin_deduct_aura(uuid, integer, text) to authenticated;
