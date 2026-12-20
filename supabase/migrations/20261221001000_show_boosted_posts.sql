-- Post boosts were charged and recorded (post_boosts) but nothing in the app read them, so boosted posts weren't shown more.
-- active_boosts() lists boosted posts that should be shown now:
--   * the boost hasn't expired (3 days) and hasn't yet reached its target_views (unique viewers since the boost started),
--   * the post is public, not archived, not 18+, not a story and not scheduled for later,
--   * the person asking hasn't already viewed it (so each showing can reach someone new).
-- _placement 'feed' = every boost (Starter, Explore, Trending) for the For you feed;
-- _placement 'explore' = Explore and Trending boosts, for the top of Explore. Trending comes first, then Explore, then Starter.
-- It only returns ids: the app then loads the posts normally, so all the usual privacy rules still apply.
create or replace function public.active_boosts(_placement text default 'feed', _limit integer default 3)
returns table(post_id uuid, tier text)
language sql stable security definer set search_path = '' as $$
  select x.post_id, x.tier from (
    select distinct on (b.post_id) b.post_id, b.tier,
      case b.tier when 'trending' then 0 when 'explore' then 1 else 2 end as weight
    from public.post_boosts b
    join public.posts p on p.id = b.post_id
    where b.expires_at > now()
      and p.archived_at is null and coalesce(p.is_adult, false) = false
      and p.media_type is distinct from 'story' and p.created_at <= now()
      and coalesce(p.visibility, 'public') = 'public'
      and (_placement = 'feed' or (_placement = 'explore' and b.tier in ('explore', 'trending')))
      and (select count(*) from public.post_viewers v where v.post_id = b.post_id and v.created_at >= b.created_at) < b.target_views
      and not exists (select 1 from public.post_viewers v where v.post_id = b.post_id and v.viewer_id = auth.uid())
    order by b.post_id, case b.tier when 'trending' then 0 when 'explore' then 1 else 2 end
  ) x
  order by x.weight, random()
  limit least(greatest(coalesce(_limit, 3), 1), 20)
$$;
revoke execute on function public.active_boosts(text, integer) from public, anon;
grant execute on function public.active_boosts(text, integer) to authenticated;
