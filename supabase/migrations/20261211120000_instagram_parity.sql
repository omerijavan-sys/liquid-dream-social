-- Instagram-parity backend for PrimeGram X: blocks everywhere, stories that expire, story viewers,
-- archive / pin / alt text for posts, pinned comments, Restrict, Hidden Words, Mute, Favorites,
-- saved collections and inbox notes.
--
-- Builds on what production already has (applied 2026-12-10 for PrimeGram Elite, same database):
-- post_saves, post_comment_likes, post_comments.parent_id, story_highlights / story_highlight_items(post_id),
-- post_tags, follow_requests, close_friends, profiles.is_private, can_see_user(), is_private_account(),
-- follow_or_request() and respond_follow_request().
--
-- Policies here are RESTRICTIVE where they narrow access, so they AND with the existing permissive ones.
-- Additive and safe to run twice.

-- ===========================================================================
-- Helpers
-- ===========================================================================

-- True when _uid has blocked the caller. Used to hide the blocker's profile from the person they blocked
-- (the blocker still sees the blocked profile, so they can find it and unblock).
create or replace function public.has_blocked_me(_uid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_blocks where blocker_id = _uid and blocked_id = auth.uid());
$$;

-- Same rules as before (yourself, admins, public accounts, approved followers), now also never across a block.
create or replace function public.can_see_user(p_owner uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_owner = auth.uid()
    or has_role(auth.uid(), 'admin')
    or is_minor_admin(auth.uid())
    or (
      not blocked_either_way(p_owner)
      and (
        not is_private_account(p_owner)
        or exists (select 1 from follows where follower_id = auth.uid() and following_id = p_owner)
      )
    )
$$;

-- Looked up as the owner, so the posts policy and the highlight-items policy don't recurse into each other.
create or replace function public.story_in_highlight(p_post uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.story_highlight_items where post_id = p_post);
$$;

grant execute on function public.has_blocked_me(uuid), public.story_in_highlight(uuid) to authenticated;

-- ===========================================================================
-- Settings: private account toggle, Hidden Words
-- ===========================================================================

alter table public.user_settings add column if not exists hidden_words text[] not null default '{}';
do $$ begin
  alter table public.user_settings add constraint user_settings_hidden_words_limit check (cardinality(hidden_words) <= 200);
exception when duplicate_object then null; end $$;

-- Enforcement reads profiles.is_private (shared with PrimeGram Elite). Older PrimeGram X builds flip
-- user_settings.is_private instead, so carry a real change across; saving other settings never overwrites it.
create or replace function public._sync_private_setting() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' and not new.is_private then return null; end if;
  if tg_op = 'UPDATE' and old.is_private is not distinct from new.is_private then return null; end if;
  update profiles set is_private = new.is_private
    where user_id = new.user_id and is_private is distinct from new.is_private;
  return null;
end $$;
drop trigger if exists sync_private_setting on public.user_settings;
create trigger sync_private_setting after insert or update of is_private on public.user_settings
  for each row execute function public._sync_private_setting();

-- ===========================================================================
-- Restrict, Mute, Favorites, saved collections, notes
-- ===========================================================================

-- Restrict: their comments on your posts are only visible to them (and you); they don't know.
create table if not exists public.user_restricts (
  owner_id uuid not null references auth.users(id) on delete cascade,
  restricted_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, restricted_id),
  check (owner_id <> restricted_id)
);
-- Mute: hide someone's posts and/or stories from your feed without unfollowing. They aren't told.
create table if not exists public.user_mutes (
  owner_id uuid not null references auth.users(id) on delete cascade,
  muted_id uuid not null references auth.users(id) on delete cascade,
  mute_posts boolean not null default true,
  mute_stories boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (owner_id, muted_id),
  check (owner_id <> muted_id)
);
-- Favorites: the people whose posts make up your Favorites feed.
create table if not exists public.user_favorites (
  owner_id uuid not null references auth.users(id) on delete cascade,
  favorite_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, favorite_id),
  check (owner_id <> favorite_id)
);
-- Saved collections: named folders for saved posts.
create table if not exists public.saved_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists saved_collections_user on public.saved_collections (user_id, created_at);
alter table public.post_saves add column if not exists collection_id uuid references public.saved_collections(id) on delete set null;
create index if not exists post_saves_collection on public.post_saves (collection_id) where collection_id is not null;
-- Notes: a short line shown above the inbox for 24 hours, to people who can see your content.
create table if not exists public.user_notes (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  content text not null check (char_length(btrim(content)) between 1 and 60),
  created_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['user_restricts','user_mutes','user_favorites','saved_collections','user_notes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end $$;
grant update (collection_id) on public.post_saves to authenticated;

drop policy if exists "own restricts" on public.user_restricts;
create policy "own restricts" on public.user_restricts for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "own mutes" on public.user_mutes;
create policy "own mutes" on public.user_mutes for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "own favorites" on public.user_favorites;
create policy "own favorites" on public.user_favorites for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
drop policy if exists "own collections" on public.saved_collections;
create policy "own collections" on public.saved_collections for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own post saves move" on public.post_saves;
create policy "own post saves move" on public.post_saves for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and (collection_id is null
    or exists (select 1 from public.saved_collections c where c.id = collection_id and c.user_id = (select auth.uid())))));
drop policy if exists "Restrict: save into your own collections" on public.post_saves;
create policy "Restrict: save into your own collections" on public.post_saves as restrictive for insert to authenticated
  with check (collection_id is null
    or exists (select 1 from public.saved_collections c where c.id = collection_id and c.user_id = (select auth.uid())));

drop policy if exists "notes: own" on public.user_notes;
create policy "notes: own" on public.user_notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "notes: visible for a day to people who can see you" on public.user_notes;
create policy "notes: visible for a day to people who can see you" on public.user_notes for select to authenticated
  using (created_at > now() - interval '24 hours' and public.can_see_user(user_id));

create or replace function public._list_limits() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Nested on purpose: each table's row only has its own columns.
  if tg_table_name = 'user_favorites' then
    if (select count(*) from user_favorites where owner_id = new.owner_id) >= 50 then
      raise exception 'You can have up to 50 favorites' using errcode = '54000';
    end if;
  elsif tg_table_name = 'saved_collections' then
    if (select count(*) from saved_collections where user_id = new.user_id) >= 100 then
      raise exception 'You can have up to 100 collections' using errcode = '54000';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists favorites_limit on public.user_favorites;
create trigger favorites_limit before insert on public.user_favorites for each row execute function public._list_limits();
drop trigger if exists collections_limit on public.saved_collections;
create trigger collections_limit before insert on public.saved_collections for each row execute function public._list_limits();

-- ===========================================================================
-- Posts: archive, pin to profile, alt text; stories expire after 24 hours
-- ===========================================================================

alter table public.posts add column if not exists archived_at timestamptz;
alter table public.posts add column if not exists pinned_at timestamptz;
alter table public.posts add column if not exists alt_text text;
do $$ begin
  alter table public.posts add constraint posts_alt_text_length check (alt_text is null or char_length(alt_text) <= 1000);
exception when duplicate_object then null; end $$;
create index if not exists posts_user_pinned on public.posts (user_id, pinned_at desc) where pinned_at is not null;

create or replace function public._post_pin_limit() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.pinned_at is not null and old.pinned_at is null
     and (select count(*) from posts where user_id = new.user_id and pinned_at is not null and id <> new.id) >= 3 then
    raise exception 'You can pin up to 3 posts' using errcode = '54000';
  end if;
  return new;
end $$;
drop trigger if exists post_pin_limit on public.posts;
create trigger post_pin_limit before update of pinned_at on public.posts for each row execute function public._post_pin_limit();

-- Others never see archived posts, or stories older than 24 hours unless they were saved to a highlight.
-- The owner always sees their own (that's their archive). Moderators see everything.
drop policy if exists "Restrict: archive and story expiry" on public.posts;
create policy "Restrict: archive and story expiry" on public.posts as restrictive for select to authenticated using (
  user_id = (select auth.uid())
  or public.has_role((select auth.uid()), 'admin')
  or public.is_minor_admin((select auth.uid()))
  or (
    archived_at is null
    and (media_type is distinct from 'story' or created_at > now() - interval '24 hours' or public.story_in_highlight(id))
  )
);

-- Highlights follow the owner's privacy and blocks.
drop policy if exists "Restrict: highlights follow privacy" on public.story_highlights;
create policy "Restrict: highlights follow privacy" on public.story_highlights as restrictive for select to authenticated
  using (public.can_see_user(user_id));
drop policy if exists "Restrict: highlight items follow their highlight" on public.story_highlight_items;
create policy "Restrict: highlight items follow their highlight" on public.story_highlight_items as restrictive for select to authenticated
  using (exists (select 1 from public.story_highlights h where h.id = highlight_id));

-- Story viewers.
create table if not exists public.story_views (
  post_id uuid not null references public.posts(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  viewed_at timestamptz not null default now(),
  primary key (post_id, viewer_id)
);
create index if not exists story_views_viewer on public.story_views (viewer_id);
alter table public.story_views enable row level security;
revoke all on public.story_views from anon;
grant select, insert on public.story_views to authenticated;
drop policy if exists "story views: viewer or story owner" on public.story_views;
create policy "story views: viewer or story owner" on public.story_views for select to authenticated using (
  viewer_id = (select auth.uid())
  or exists (select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid()))
);
-- Only for a story you can see (the posts subquery applies the posts rules) that isn't your own.
drop policy if exists "story views: record your own view" on public.story_views;
create policy "story views: record your own view" on public.story_views for insert to authenticated with check (
  viewer_id = (select auth.uid())
  and exists (select 1 from public.posts p where p.id = post_id and p.media_type = 'story' and p.user_id <> (select auth.uid()))
);

-- ===========================================================================
-- Comments: blocks, Restrict and Hidden Words; pinned comments; owners moderate their posts
-- ===========================================================================

alter table public.post_comments add column if not exists pinned_at timestamptz;

-- Is this comment shown to the caller? The author and the post's owner always see it (blocks aside).
-- Everyone else doesn't see comments from people the owner restricted, or that contain the owner's hidden words.
create or replace function public.comment_visible(p_post uuid, p_author uuid, p_content text)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); owner uuid; words text[];
begin
  if p_author = me then return true; end if;
  if blocked_either_way(p_author) then return false; end if;
  select user_id into owner from posts where id = p_post;
  if owner is null or owner = me then return true; end if;
  if exists (select 1 from user_restricts where owner_id = owner and restricted_id = p_author) then return false; end if;
  select hidden_words into words from user_settings where user_id = owner;
  if words is not null and exists (
    select 1 from unnest(words) w where char_length(btrim(w)) > 0 and position(lower(btrim(w)) in lower(p_content)) > 0
  ) then return false; end if;
  return true;
end $$;
grant execute on function public.comment_visible(uuid, uuid, text) to authenticated;

drop policy if exists "Restrict: comment visibility" on public.post_comments;
create policy "Restrict: comment visibility" on public.post_comments as restrictive for select to authenticated
  using (public.comment_visible(post_id, user_id, content));
drop policy if exists "Post owners remove comments on their posts" on public.post_comments;
create policy "Post owners remove comments on their posts" on public.post_comments for delete to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and p.user_id = (select auth.uid())));

drop policy if exists "Restrict: reel comments hide blocked people" on public.reel_comments;
create policy "Restrict: reel comments hide blocked people" on public.reel_comments as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or not public.blocked_either_way(user_id));
drop policy if exists "Restrict: story comments hide blocked people" on public.story_comments;
create policy "Restrict: story comments hide blocked people" on public.story_comments as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or not public.blocked_either_way(user_id));

-- Pin up to 3 comments on your own post.
create or replace function public.set_comment_pin(p_comment uuid, p_pinned boolean)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); _post uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  select c.post_id into _post from post_comments c join posts p on p.id = c.post_id where c.id = p_comment and p.user_id = me;
  if _post is null then raise exception 'Only the post''s owner can pin comments' using errcode = '42501'; end if;
  if p_pinned and (select count(*) from post_comments where post_id = _post and pinned_at is not null and id <> p_comment) >= 3 then
    raise exception 'You can pin up to 3 comments' using errcode = '54000';
  end if;
  update post_comments set pinned_at = case when p_pinned then now() else null end where id = p_comment;
end $$;
revoke execute on function public.set_comment_pin(uuid, boolean) from public, anon;
grant execute on function public.set_comment_pin(uuid, boolean) to authenticated;

-- ===========================================================================
-- Blocks reach everything: profiles, interactions, follows
-- ===========================================================================

drop policy if exists "Restrict: hide profiles of people who blocked you" on public.profiles;
create policy "Restrict: hide profiles of people who blocked you" on public.profiles as restrictive for select to authenticated
  using (user_id = (select auth.uid()) or not public.has_blocked_me(user_id));

-- Liking, commenting, saving and reposting need the target to be visible to you (posts/reels rules decide).
drop policy if exists "Restrict: like visible posts" on public.post_likes;
create policy "Restrict: like visible posts" on public.post_likes as restrictive for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "Restrict: comment on visible posts" on public.post_comments;
create policy "Restrict: comment on visible posts" on public.post_comments as restrictive for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "Restrict: like visible reels" on public.reel_likes;
create policy "Restrict: like visible reels" on public.reel_likes as restrictive for insert to authenticated
  with check (exists (select 1 from public.reels r where r.id = reel_id));
drop policy if exists "Restrict: comment on visible reels" on public.reel_comments;
create policy "Restrict: comment on visible reels" on public.reel_comments as restrictive for insert to authenticated
  with check (exists (select 1 from public.reels r where r.id = reel_id));
drop policy if exists "Restrict: save visible reels" on public.reel_saves;
create policy "Restrict: save visible reels" on public.reel_saves as restrictive for insert to authenticated
  with check (exists (select 1 from public.reels r where r.id = reel_id));
drop policy if exists "Restrict: repost visible reels" on public.reel_reposts;
create policy "Restrict: repost visible reels" on public.reel_reposts as restrictive for insert to authenticated
  with check (exists (select 1 from public.reels r where r.id = reel_id));

drop policy if exists "Restrict: no follows across a block" on public.follows;
create policy "Restrict: no follows across a block" on public.follows as restrictive for insert to authenticated
  with check (not public.blocked_either_way(following_id));
drop policy if exists "Restrict: no follow requests across a block" on public.follow_requests;
create policy "Restrict: no follow requests across a block" on public.follow_requests as restrictive for insert to authenticated
  with check (not public.blocked_either_way(target_id));

-- Tags and mentions: with "Allow tags from everyone" off, only people you follow can tag you.
create or replace function public.can_tag(p_user uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select allow_tags from user_settings where user_id = p_user), true)
    or exists (select 1 from follows where follower_id = p_user and following_id = auth.uid());
$$;
grant execute on function public.can_tag(uuid) to authenticated;
drop policy if exists "Restrict: respect tag settings" on public.post_tags;
create policy "Restrict: respect tag settings" on public.post_tags as restrictive for insert to authenticated
  with check (public.can_tag(user_id));

-- Same behaviour as before, with a clear message when a block is in the way.
create or replace function public.follow_or_request(p_target uuid)
returns text language plpgsql set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  if p_target = me then raise exception 'You can''t follow yourself' using errcode = '22023'; end if;
  if blocked_either_way(p_target) then raise exception 'This account isn''t available' using errcode = '42501'; end if;
  if exists (select 1 from follows where follower_id = me and following_id = p_target) then return 'following'; end if;
  if is_private_account(p_target) then
    insert into follow_requests (requester_id, target_id) values (me, p_target) on conflict do nothing;
    return 'requested';
  end if;
  insert into follows (follower_id, following_id) values (me, p_target) on conflict do nothing;
  return 'following';
end $$;

-- Blocking ends follows, pending requests and close-friend lists in both directions.
create or replace function public._block_cleanup() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from follows
    where (follower_id = new.blocker_id and following_id = new.blocked_id)
       or (follower_id = new.blocked_id and following_id = new.blocker_id);
  delete from follow_requests
    where (requester_id = new.blocker_id and target_id = new.blocked_id)
       or (requester_id = new.blocked_id and target_id = new.blocker_id);
  delete from close_friends
    where (owner_id = new.blocker_id and friend_id = new.blocked_id)
       or (owner_id = new.blocked_id and friend_id = new.blocker_id);
  delete from user_favorites
    where (owner_id = new.blocker_id and favorite_id = new.blocked_id)
       or (owner_id = new.blocked_id and favorite_id = new.blocker_id);
  return null;
end $$;
drop trigger if exists block_cleanup on public.user_blocks;
create trigger block_cleanup after insert on public.user_blocks for each row execute function public._block_cleanup();

-- Remove one of your followers (handy once an account goes private).
create or replace function public.remove_follower(p_follower uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  delete from follows where follower_id = p_follower and following_id = auth.uid();
end $$;
revoke execute on function public.remove_follower(uuid) from public, anon;
grant execute on function public.remove_follower(uuid) to authenticated;

revoke execute on function public._sync_private_setting(), public._list_limits(), public._post_pin_limit(),
  public._block_cleanup() from public, anon, authenticated;

notify pgrst, 'reload schema';
