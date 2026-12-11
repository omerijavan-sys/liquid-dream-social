-- Private accounts, blocking everywhere, and real stories (24h expiry, viewers, highlights).
--
-- The base policies on posts, reels, comments and profiles were created outside these migrations,
-- so this file adds RESTRICTIVE policies: Postgres ANDs them with whatever permissive policies exist,
-- which tightens access without depending on the names of the existing ones.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_private_account(_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_private from public.user_settings where user_id = _uid), false);
$$;

-- True when _uid has blocked the caller (used to hide the blocker's profile from the person they blocked;
-- the blocker still sees the blocked profile, so they can find it again and unblock).
create or replace function public.has_blocked_me(_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks where blocker_id = _uid and blocked_id = auth.uid());
$$;

-- Can the caller see what _owner posts? Yourself and admins always; never across a block;
-- a private account only to its approved followers.
create or replace function public.can_view_user_content(_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when _owner = auth.uid() then true
    when auth.uid() is not null and public.has_role(auth.uid(), 'admin') then true
    when public.blocked_either_way(_owner) then false
    when not public.is_private_account(_owner) then true
    else exists (select 1 from public.follows where follower_id = auth.uid() and following_id = _owner)
  end;
$$;

grant execute on function public.is_private_account(uuid) to authenticated;
grant execute on function public.has_blocked_me(uuid) to anon, authenticated;
grant execute on function public.can_view_user_content(uuid) to anon, authenticated;

create index if not exists idx_follows_follower_following on public.follows (follower_id, following_id);
create index if not exists idx_posts_story_owner_time on public.posts (user_id, created_at desc) where media_type = 'story';

-- ---------------------------------------------------------------------------
-- Stories: highlights and viewers (tables first: the posts policy below refers to highlights)
-- ---------------------------------------------------------------------------

create table if not exists public.story_highlights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 30),
  cover_url text,
  created_at timestamptz not null default now()
);
create index if not exists idx_story_highlights_user on public.story_highlights (user_id, created_at);

create table if not exists public.story_highlight_items (
  highlight_id uuid not null references public.story_highlights(id) on delete cascade,
  story_id uuid not null references public.posts(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (highlight_id, story_id)
);
create index if not exists idx_story_highlight_items_story on public.story_highlight_items (story_id);

create table if not exists public.story_views (
  story_id uuid not null references public.posts(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
create index if not exists idx_story_views_viewer on public.story_views (viewer_id);

alter table public.story_highlights enable row level security;
alter table public.story_highlight_items enable row level security;
alter table public.story_views enable row level security;
revoke all on public.story_highlights, public.story_highlight_items, public.story_views from anon;
grant select, insert, update, delete on public.story_highlights to authenticated;
grant select, insert, delete on public.story_highlight_items to authenticated;
grant select, insert on public.story_views to authenticated;

drop policy if exists "Highlights: visible like the owner's posts" on public.story_highlights;
create policy "Highlights: visible like the owner's posts" on public.story_highlights
  for select to authenticated using (public.can_view_user_content(user_id));
drop policy if exists "Highlights: owner writes" on public.story_highlights;
create policy "Highlights: owner writes" on public.story_highlights
  for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "Highlight items: visible with the highlight" on public.story_highlight_items;
create policy "Highlight items: visible with the highlight" on public.story_highlight_items
  for select to authenticated using (exists (select 1 from public.story_highlights h where h.id = highlight_id));
drop policy if exists "Highlight items: owner adds own stories" on public.story_highlight_items;
create policy "Highlight items: owner adds own stories" on public.story_highlight_items
  for insert to authenticated with check (
    exists (select 1 from public.story_highlights h where h.id = highlight_id and h.user_id = (select auth.uid()))
    and exists (select 1 from public.posts p where p.id = story_id and p.user_id = (select auth.uid()) and p.media_type = 'story')
  );
drop policy if exists "Highlight items: owner removes" on public.story_highlight_items;
create policy "Highlight items: owner removes" on public.story_highlight_items
  for delete to authenticated using (exists (select 1 from public.story_highlights h where h.id = highlight_id and h.user_id = (select auth.uid())));

-- Viewers: you see your own views; a story's owner sees everyone who viewed it.
drop policy if exists "Story views: viewer or story owner" on public.story_views;
create policy "Story views: viewer or story owner" on public.story_views
  for select to authenticated using (
    viewer_id = (select auth.uid())
    or exists (select 1 from public.posts p where p.id = story_id and p.user_id = (select auth.uid()))
  );
-- Only for a story you can actually see (the posts subquery applies the posts policies) and that isn't yours.
drop policy if exists "Story views: record your own view" on public.story_views;
create policy "Story views: record your own view" on public.story_views
  for insert to authenticated with check (
    viewer_id = (select auth.uid())
    and exists (select 1 from public.posts p where p.id = story_id and p.media_type = 'story' and p.user_id <> (select auth.uid()))
  );

-- Looked up as the owner so the posts policy and the highlight-items policy don't recurse into each other.
create or replace function public.story_in_highlight(_story uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.story_highlight_items where story_id = _story);
$$;
grant execute on function public.story_in_highlight(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Content visibility (restrictive: ANDed with the existing policies)
-- ---------------------------------------------------------------------------

-- Posts (stories are posts with media_type 'story'): private/blocked rules, and stories expire after
-- 24 hours for everyone but their owner (their archive) unless saved to a highlight.
drop policy if exists "Restrict: posts privacy, blocks and story expiry" on public.posts;
create policy "Restrict: posts privacy, blocks and story expiry" on public.posts
  as restrictive for select using (
    public.can_view_user_content(user_id)
    and (
      media_type is distinct from 'story'
      or user_id = (select auth.uid())
      or created_at > now() - interval '24 hours'
      or public.story_in_highlight(id)
    )
  );

drop policy if exists "Restrict: reels privacy and blocks" on public.reels;
create policy "Restrict: reels privacy and blocks" on public.reels
  as restrictive for select using (public.can_view_user_content(user_id));

-- Comments show only on posts you can see, and never from someone on the other side of a block.
drop policy if exists "Restrict: post comments visibility" on public.post_comments;
create policy "Restrict: post comments visibility" on public.post_comments
  as restrictive for select using (
    not public.blocked_either_way(user_id) and exists (select 1 from public.posts p where p.id = post_id)
  );
drop policy if exists "Restrict: reel comments visibility" on public.reel_comments;
create policy "Restrict: reel comments visibility" on public.reel_comments
  as restrictive for select using (
    not public.blocked_either_way(user_id) and exists (select 1 from public.reels r where r.id = reel_id)
  );
drop policy if exists "Restrict: story comments visibility" on public.story_comments;
create policy "Restrict: story comments visibility" on public.story_comments
  as restrictive for select using (
    not public.blocked_either_way(user_id) and exists (select 1 from public.posts p where p.id = story_id)
  );

-- Liking, commenting, saving and reposting need the target to be visible to you.
drop policy if exists "Restrict: comment on visible posts" on public.post_comments;
create policy "Restrict: comment on visible posts" on public.post_comments
  as restrictive for insert with check (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "Restrict: comment on visible reels" on public.reel_comments;
create policy "Restrict: comment on visible reels" on public.reel_comments
  as restrictive for insert with check (exists (select 1 from public.reels r where r.id = reel_id));
drop policy if exists "Restrict: comment on visible stories" on public.story_comments;
create policy "Restrict: comment on visible stories" on public.story_comments
  as restrictive for insert with check (exists (select 1 from public.posts p where p.id = story_id));
drop policy if exists "Restrict: like visible posts" on public.post_likes;
create policy "Restrict: like visible posts" on public.post_likes
  as restrictive for insert with check (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "Restrict: like visible reels" on public.reel_likes;
create policy "Restrict: like visible reels" on public.reel_likes
  as restrictive for insert with check (exists (select 1 from public.reels r where r.id = reel_id));
drop policy if exists "Restrict: save visible reels" on public.reel_saves;
create policy "Restrict: save visible reels" on public.reel_saves
  as restrictive for insert with check (exists (select 1 from public.reels r where r.id = reel_id));
drop policy if exists "Restrict: repost visible reels" on public.reel_reposts;
create policy "Restrict: repost visible reels" on public.reel_reposts
  as restrictive for insert with check (exists (select 1 from public.reels r where r.id = reel_id));

-- Someone who blocked you disappears for you (profile, search, mentions).
drop policy if exists "Restrict: hide profiles of people who blocked you" on public.profiles;
create policy "Restrict: hide profiles of people who blocked you" on public.profiles
  as restrictive for select using (user_id = (select auth.uid()) or not public.has_blocked_me(user_id));

-- Direct follows only for public accounts you are not blocked from; private accounts go through follow_user().
drop policy if exists "Restrict: follow public accounts only" on public.follows;
create policy "Restrict: follow public accounts only" on public.follows
  as restrictive for insert with check (
    not public.blocked_either_way(following_id) and not public.is_private_account(following_id)
  );

-- ---------------------------------------------------------------------------
-- Follow requests (private accounts)
-- ---------------------------------------------------------------------------

create table if not exists public.follow_requests (
  requester_id uuid not null references auth.users(id) on delete cascade,
  target_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (requester_id, target_id),
  check (requester_id <> target_id)
);
create index if not exists idx_follow_requests_target on public.follow_requests (target_id, created_at desc);

alter table public.follow_requests enable row level security;
revoke all on public.follow_requests from anon, authenticated;
grant select, delete on public.follow_requests to authenticated;   -- created only by follow_user()

drop policy if exists "Follow requests: either side reads" on public.follow_requests;
create policy "Follow requests: either side reads" on public.follow_requests
  for select to authenticated using (requester_id = (select auth.uid()) or target_id = (select auth.uid()));
drop policy if exists "Follow requests: either side cancels" on public.follow_requests;
create policy "Follow requests: either side cancels" on public.follow_requests
  for delete to authenticated using (requester_id = (select auth.uid()) or target_id = (select auth.uid()));

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('follow', 'like', 'comment', 'mention', 'message', 'reel_like', 'follow_request'));

-- The request's alert goes away whenever the request does (accepted, declined or cancelled).
create or replace function public._follow_request_gone() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from notifications where type = 'follow_request' and user_id = old.target_id and actor_id = old.requester_id;
  return null;
end $$;
drop trigger if exists follow_request_gone on public.follow_requests;
create trigger follow_request_gone after delete on public.follow_requests
  for each row execute function public._follow_request_gone();

-- Follow someone: follows a public account at once, or sends a request to a private one.
-- Returns 'following' or 'requested'.
create or replace function public.follow_user(_target uuid)
returns text language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in to follow people'; end if;
  if _target is null or _target = me then raise exception 'You can''t follow yourself'; end if;
  if public.blocked_either_way(_target) then raise exception 'This account isn''t available'; end if;
  if exists (select 1 from follows where follower_id = me and following_id = _target) then return 'following'; end if;
  if public.is_private_account(_target) then
    insert into follow_requests (requester_id, target_id) values (me, _target) on conflict do nothing;
    begin
      perform _notify(_target, me, 'follow_request', null, me, null);
    exception when others then raise warning 'notifications (follow_request): %', sqlerrm;
    end;
    return 'requested';
  end if;
  insert into follows (follower_id, following_id) values (me, _target);
  return 'following';
end $$;

-- Unfollow, or cancel a pending request.
create or replace function public.unfollow_user(_target uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from follows where follower_id = auth.uid() and following_id = _target;
  delete from follow_requests where requester_id = auth.uid() and target_id = _target;
end $$;

-- The private account approves or declines a request.
create or replace function public.respond_follow_request(_requester uuid, _accept boolean)
returns void language plpgsql security definer set search_path = public as $$
declare found_it boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from follow_requests where requester_id = _requester and target_id = auth.uid() returning true into found_it;
  if coalesce(found_it, false) and _accept and not public.blocked_either_way(_requester)
     and not exists (select 1 from follows where follower_id = _requester and following_id = auth.uid()) then
    insert into follows (follower_id, following_id) values (_requester, auth.uid());
  end if;
end $$;

-- Remove one of your followers (useful once an account goes private).
create or replace function public.remove_follower(_follower uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from follows where follower_id = _follower and following_id = auth.uid();
end $$;

revoke execute on function public.follow_user(uuid), public.unfollow_user(uuid),
  public.respond_follow_request(uuid, boolean), public.remove_follower(uuid) from public, anon;
grant execute on function public.follow_user(uuid), public.unfollow_user(uuid),
  public.respond_follow_request(uuid, boolean), public.remove_follower(uuid) to authenticated;

-- Switching to a public account approves everyone still waiting.
create or replace function public._approve_requests_when_public() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(old.is_private, false) and not coalesce(new.is_private, false) then
    insert into follows (follower_id, following_id)
      select r.requester_id, r.target_id from follow_requests r
      where r.target_id = new.user_id
        and not exists (select 1 from follows f where f.follower_id = r.requester_id and f.following_id = r.target_id);
    delete from follow_requests where target_id = new.user_id;
  end if;
  return null;
end $$;
drop trigger if exists approve_requests_when_public on public.user_settings;
create trigger approve_requests_when_public after update of is_private on public.user_settings
  for each row execute function public._approve_requests_when_public();

-- Blocking someone ends follows and pending requests in both directions.
create or replace function public._block_cleanup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from follows
    where (follower_id = new.blocker_id and following_id = new.blocked_id)
       or (follower_id = new.blocked_id and following_id = new.blocker_id);
  delete from follow_requests
    where (requester_id = new.blocker_id and target_id = new.blocked_id)
       or (requester_id = new.blocked_id and target_id = new.blocker_id);
  return null;
end $$;
drop trigger if exists block_cleanup on public.user_blocks;
create trigger block_cleanup after insert on public.user_blocks
  for each row execute function public._block_cleanup();

revoke execute on function public._follow_request_gone(), public._approve_requests_when_public(),
  public._block_cleanup() from public, anon, authenticated;

notify pgrst, 'reload schema';
