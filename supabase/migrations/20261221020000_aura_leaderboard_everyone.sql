-- Aura leaderboard that ranks every person, not just the top few.
--
-- Builds on public.aura_scores() as it stands (today's scoring, or the stricter one from "Stop people faking Aura"
-- once that is applied), so it never needs to change when the scoring does.
--
-- * Everyone with a profile is ranked, including people with 0 Aura. Banned accounts are left out.
-- * Ties share a rank (two people on 500 are both #4), the same way aura_rank() has always counted.
-- * aura_leaderboard_page() returns one page at a time, so the app never downloads every user.
-- * my_aura_place() gives the signed-in person's own rank and row position for the pinned "You" row.
-- * aura_rank() now counts everyone too, so the profile's "#12 of 27" matches the leaderboard.

-- Every profile with its Aura, and whether the account is currently banned. Internal only.
create or replace function public._aura_everyone()
returns table(user_id uuid, username text, display_name text, avatar_url text, is_verified boolean, is_official boolean, badge text,
              premium_tier text, premium_until timestamptz, created_at timestamptz, aura bigint, banned boolean)
language sql stable security definer set search_path = '' as $$
  select p.user_id, p.username, p.display_name, p.avatar_url, coalesce(p.is_verified, false), coalesce(p.is_official, false), p.badge,
         p.premium_tier, p.premium_until, p.created_at,
         coalesce(s.aura, 0)::bigint,
         exists (select 1 from public.user_bans b where b.user_id = p.user_id and (b.expires_at is null or b.expires_at > now()))
  from public.profiles p
  left join public.aura_scores() s on s.user_id = p.user_id
$$;
revoke execute on function public._aura_everyone() from public, anon, authenticated;

-- Ranked list. pos is the place in the list (1, 2, 3 ...), rank is the shared rank used for ties.
create or replace function public._aura_ranked()
returns table(pos bigint, rank integer, total integer, user_id uuid, username text, display_name text, avatar_url text,
              is_verified boolean, is_official boolean, badge text, premium_tier text, premium_until timestamptz, aura bigint)
language sql stable security definer set search_path = '' as $$
  select row_number() over (order by e.aura desc, e.created_at asc, e.user_id),
         (rank() over (order by e.aura desc))::integer,
         (count(*) over ())::integer,
         e.user_id, e.username, e.display_name, e.avatar_url, e.is_verified, e.is_official, e.badge, e.premium_tier, e.premium_until, e.aura
  from public._aura_everyone() e
  where not e.banned
$$;
revoke execute on function public._aura_ranked() from public, anon, authenticated;

-- One page of the leaderboard. _offset counts rows already shown; at most 100 rows per call.
-- People the caller has blocked, or who blocked the caller, are skipped (their rank number stays, so the numbers jump).
create or replace function public.aura_leaderboard_page(_offset integer default 0, _limit integer default 50)
returns table(pos bigint, rank integer, total integer, user_id uuid, username text, display_name text, avatar_url text,
              is_verified boolean, is_official boolean, badge text, premium_tier text, premium_until timestamptz, aura bigint)
language sql stable security definer set search_path = '' as $$
  select r.pos, r.rank, r.total, r.user_id, r.username, r.display_name, r.avatar_url,
         r.is_verified, r.is_official, r.badge, r.premium_tier, r.premium_until, r.aura
  from public._aura_ranked() r
  where auth.uid() is not null
    and r.pos > greatest(coalesce(_offset, 0), 0)
    and not exists (
      select 1 from public.user_blocks b
      where (b.blocker_id = auth.uid() and b.blocked_id = r.user_id) or (b.blocked_id = auth.uid() and b.blocker_id = r.user_id)
    )
  order by r.pos
  limit least(greatest(coalesce(_limit, 50), 1), 100)
$$;
revoke execute on function public.aura_leaderboard_page(integer, integer) from public, anon;
grant execute on function public.aura_leaderboard_page(integer, integer) to authenticated;

-- The signed-in person's own place.
create or replace function public.my_aura_place()
returns table(pos bigint, rank integer, total integer, aura bigint)
language sql stable security definer set search_path = '' as $$
  select r.pos, r.rank, r.total, r.aura from public._aura_ranked() r where r.user_id = auth.uid()
$$;
revoke execute on function public.my_aura_place() from public, anon;
grant execute on function public.my_aura_place() to authenticated;

-- Profile rank now counts everyone (not only people who already have Aura), leaving banned accounts out.
create or replace function public.aura_rank(_user uuid) returns table(aura bigint, rank integer, total_users integer)
language sql stable security definer set search_path = '' as $$
  with e as (select * from public._aura_everyone()),
  me as (select coalesce((select e.aura from e where e.user_id = _user), 0) a)
  select (select a from me),
         (1 + (select count(*) from e where not e.banned and e.aura > (select a from me)))::integer,
         (select count(*) from e where not e.banned)::integer
$$;
revoke execute on function public.aura_rank(uuid) from public, anon;
grant execute on function public.aura_rank(uuid) to authenticated;
