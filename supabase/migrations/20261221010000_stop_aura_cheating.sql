-- Stop people faking Aura.
--
-- Before this, anyone could raise their own Aura (and win Top Creators and challenges) by:
--   * editing likes_count / views_count on their own posts and reels (the owner UPDATE policies allow every column),
--   * creating a post or reel with likes_count / views_count already filled in,
--   * liking or commenting on their own posts (each self-comment was worth 10 Aura, with no limit),
--   * one person spamming many comments on the same post,
--   * moving a reel's created_at so an old popular reel stays in "this week" or lands inside a challenge window,
--   * clearing source_post_id on a video post's automatic reel so the same video counts twice.
--
-- After this:
--   * likes_count and views_count only change through a real like, unlike or view (the counting triggers and
--     register_*_view run as the table owner; a signed-in user writing to the table directly can't change them),
--   * Aura, Top Creators, "my week" rank and challenge leaderboards count likes, viewers and commenters
--     from other people only, one comment counted per person per post,
--   * engagement from accounts younger than aura_min_account_age() (1 day) doesn't count yet,
--     which makes throwaway accounts much less useful; it starts counting once the account is a day old,
--   * a reel's created_at and source_post_id can't be changed by its owner,
--   * bought Aura (aura_purchases) still counts in full.

-- 1. Counts can only move through real likes and views. -------------------------------------------------------

-- Deliberately NOT security definer: current_user is then the role running the statement.
-- Direct writes from the app run as 'authenticated' (or 'anon'); the like/view counting functions are
-- security definer and run as the table owner, so they pass.
create or replace function public._guard_engagement_counts()
returns trigger language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.likes_count := 0;
    new.views_count := 0;
    if tg_table_name = 'reels' then
      new.source_post_id := null;   -- only the automatic video-post-to-reel trigger sets this
      new.created_at := now();      -- reels can't be back- or forward-dated
    end if;
  else
    new.likes_count := old.likes_count;
    new.views_count := old.views_count;
    if tg_table_name = 'reels' then
      new.source_post_id := old.source_post_id;
      new.created_at := old.created_at;
    end if;
  end if;
  return new;
end $$;
revoke execute on function public._guard_engagement_counts() from public, anon, authenticated;

drop trigger if exists guard_engagement_counts on public.posts;
create trigger guard_engagement_counts before insert or update on public.posts
  for each row execute function public._guard_engagement_counts();

drop trigger if exists guard_engagement_counts on public.reels;
create trigger guard_engagement_counts before insert or update on public.reels
  for each row execute function public._guard_engagement_counts();

-- 2. Whose engagement counts. -----------------------------------------------------------------------------------

-- Likes, views and comments from accounts younger than this don't earn anyone Aura yet.
-- Change the interval here to tune it (e.g. '0 days' to turn it off).
create or replace function public.aura_min_account_age()
returns interval language sql immutable set search_path = '' as $$ select interval '1 day' $$;

-- People whose engagement counts right now.
create or replace function public._aura_trusted_users()
returns table(id uuid) language sql stable security definer set search_path = '' as $$
  select u.id from auth.users u
  where u.created_at <= now() - public.aura_min_account_age()
    and coalesce(u.is_anonymous, false) = false
$$;
revoke execute on function public._aura_trusted_users() from public, anon, authenticated;

-- Real likes / viewers on one post or reel: other people only, from trusted accounts.
create or replace function public._real_post_likes(_post uuid, _owner uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.post_likes l join public._aura_trusted_users() t on t.id = l.user_id
  where l.post_id = _post and l.user_id <> _owner $$;
create or replace function public._real_post_views(_post uuid, _owner uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.post_viewers v join public._aura_trusted_users() t on t.id = v.viewer_id
  where v.post_id = _post and v.viewer_id <> _owner $$;
create or replace function public._real_reel_likes(_reel uuid, _owner uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.reel_likes l join public._aura_trusted_users() t on t.id = l.user_id
  where l.reel_id = _reel and l.user_id <> _owner $$;
create or replace function public._real_reel_views(_reel uuid, _owner uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select count(*) from public.reel_viewers v join public._aura_trusted_users() t on t.id = v.viewer_id
  where v.reel_id = _reel and v.viewer_id <> _owner $$;
revoke execute on function public._real_post_likes(uuid, uuid), public._real_post_views(uuid, uuid),
  public._real_reel_likes(uuid, uuid), public._real_reel_views(uuid, uuid) from public, anon, authenticated;

-- 3. Aura score. ------------------------------------------------------------------------------------------------
-- Same points as before (5 per post like, 6 per reel like, 1 per viewer, 10 per comment) plus bought Aura,
-- but counted from the real like / viewer / comment rows instead of the editable counters:
-- other people only, trusted accounts only, and one comment per person per post or reel.
-- Reels made automatically from a video post are still not counted twice.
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
  ) select u, sum(a)::bigint from parts group by u $$;
revoke execute on function public.aura_scores() from public, anon, authenticated;

-- 4. Weekly Top Creators and "my week" rank: same scoring as before (3 per like + 1 per viewer),
--    but only real likes and viewers from other people count.
create or replace function public.top_creators_week(_limit integer default 20)
returns table(user_id uuid, username text, display_name text, avatar_url text, score bigint, likes bigint, views bigint, items bigint)
language sql stable security definer set search_path = 'public' as $$
  with c as (
    select p.user_id, public._real_post_likes(p.id, p.user_id) l, public._real_post_views(p.id, p.user_id) v from public.posts p
      where p.created_at > now() - interval '7 days' and coalesce(p.is_adult, false) = false and p.visibility = 'public'
    union all
    select r.user_id, public._real_reel_likes(r.id, r.user_id), public._real_reel_views(r.id, r.user_id) from public.reels r
      where r.created_at > now() - interval '7 days' and r.visibility = 'public'
  ), s as (
    select user_id, sum(l)::bigint likes, sum(v)::bigint views, count(*)::bigint items,
           (sum(l) * 3 + sum(v))::bigint score
    from c group by user_id
  )
  select s.user_id, pr.username, pr.display_name, pr.avatar_url, s.score, s.likes, s.views, s.items
  from s join public.profiles pr on pr.user_id = s.user_id
  where s.score > 0
  order by s.score desc, s.items desc
  limit least(greatest(_limit, 1), 50);
$$;

create or replace function public.my_week_rank()
returns table(rank bigint, total bigint, score bigint, likes bigint, views bigint, items bigint)
language sql stable security definer set search_path = 'public' as $$
  with c as (
    select p.user_id, public._real_post_likes(p.id, p.user_id) l, public._real_post_views(p.id, p.user_id) v from public.posts p
      where p.created_at > now() - interval '7 days' and coalesce(p.is_adult, false) = false and p.visibility = 'public'
    union all
    select r.user_id, public._real_reel_likes(r.id, r.user_id), public._real_reel_views(r.id, r.user_id) from public.reels r
      where r.created_at > now() - interval '7 days' and r.visibility = 'public'
  ), s as (
    select user_id, sum(l)::bigint likes, sum(v)::bigint views, count(*)::bigint items, (sum(l) * 3 + sum(v))::bigint score
    from c group by user_id
  ), ranked as (
    select s.*, rank() over (order by score desc, items desc) rk, count(*) over () tot from s where s.score > 0
  )
  select rk::bigint, tot::bigint, score, likes, views, items from ranked where user_id = auth.uid();
$$;

-- 5. Challenge leaderboards rank by real likes from other people.
create or replace function public.challenge_leaderboard(_challenge uuid, _limit integer default 20)
returns table(kind text, id uuid, user_id uuid, username text, display_name text, avatar_url text, media_url text, thumbnail_url text, caption text, likes integer)
language sql stable security definer set search_path = 'public' as $$
  with c as (select hashtag, starts_at, ends_at from challenges where id = _challenge)
  select * from (
    select 'post'::text, p.id, p.user_id, pr.username, pr.display_name, pr.avatar_url, p.media_url, p.thumbnail_url, p.caption,
           public._real_post_likes(p.id, p.user_id)::integer
    from posts p join c on true join profiles pr on pr.user_id = p.user_id
    where p.caption ilike '%#' || c.hashtag || '%' and p.created_at between c.starts_at and c.ends_at
      and coalesce(p.is_adult,false) = false and coalesce(p.visibility,'public') = 'public' and not pr.is_private
    union all
    select 'reel'::text, r.id, r.user_id, pr.username, pr.display_name, pr.avatar_url, r.video_url, r.thumbnail_url, r.caption,
           public._real_reel_likes(r.id, r.user_id)::integer
    from reels r join c on true join profiles pr on pr.user_id = r.user_id
    where r.caption ilike '%#' || c.hashtag || '%' and r.created_at between c.starts_at and c.ends_at
      and coalesce(r.visibility,'public') = 'public' and not pr.is_private
  ) e order by 10 desc, 2 limit greatest(1, least(_limit, 50));
$$;
