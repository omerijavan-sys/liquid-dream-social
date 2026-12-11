-- Instagram parity, part 2: story stickers, message requests, GIFs, collab posts, hashtag follows,
-- vanish mode and shopping. (Typing indicators and live guests use realtime only, no tables.)

-- ---------------------------------------------------------------- notification types
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'follow','like','comment','mention','message','reel_like','follow_request','follow_accept',
  'collab','collab_accept','sticker'
]));

-- ---------------------------------------------------------------- story stickers
-- posts.story_sticker: { type: poll|quiz|question|slider|countdown|add_yours, question?, options?[], correct?,
--   emoji?, ends_at?, prompt?, root? }  (root: the story that started an "Add Yours" chain)
alter table public.posts add column if not exists story_sticker jsonb;

create or replace function public._guard_story_sticker()
returns trigger language plpgsql set search_path to 'public' as $$
declare _t text;
begin
  if new.story_sticker is null then return new; end if;
  _t := new.story_sticker->>'type';
  if new.media_type <> 'story' or jsonb_typeof(new.story_sticker) <> 'object' or length(new.story_sticker::text) > 1500
     or coalesce(_t, '') not in ('poll','quiz','question','slider','countdown','add_yours') then
    raise exception 'Stickers go on stories only';
  end if;
  if _t in ('poll','quiz') and (jsonb_typeof(new.story_sticker->'options') <> 'array'
       or jsonb_array_length(new.story_sticker->'options') not between 2 and 4) then
    raise exception 'A poll or quiz needs 2 to 4 answers';
  end if;
  return new;
end $$;
drop trigger if exists guard_story_sticker on public.posts;
create trigger guard_story_sticker before insert or update of story_sticker on public.posts
  for each row execute function public._guard_story_sticker();

create table if not exists public.story_sticker_responses (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  answer jsonb not null check (length(answer::text) <= 600),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
alter table public.story_sticker_responses enable row level security;
drop policy if exists "Answer a sticker" on public.story_sticker_responses;
create policy "Answer a sticker" on public.story_sticker_responses for insert to authenticated
  with check (user_id = auth.uid() and exists (
    select 1 from public.posts p where p.id = post_id and p.media_type = 'story' and p.story_sticker is not null
      and p.user_id <> auth.uid() and p.created_at > now() - interval '24 hours'));
drop policy if exists "See your answers and answers to your stories" on public.story_sticker_responses;
create policy "See your answers and answers to your stories" on public.story_sticker_responses for select to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid()));
drop policy if exists "Take back your answer" on public.story_sticker_responses;
create policy "Take back your answer" on public.story_sticker_responses for delete to authenticated
  using (user_id = auth.uid());

create or replace function public._check_sticker_answer()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _s jsonb; _t text; _n int; _owner uuid; _choice int;
begin
  select story_sticker, user_id into _s, _owner from posts where id = new.post_id;
  _t := _s->>'type';
  if _t in ('poll','quiz') then
    _n := jsonb_array_length(_s->'options');
    _choice := (new.answer->>'choice')::int;
    if _choice is null or _choice < 0 or _choice >= _n then raise exception 'Pick one of the answers'; end if;
    new.answer := jsonb_build_object('choice', _choice);
  elsif _t = 'slider' then
    new.answer := jsonb_build_object('value', least(greatest(coalesce((new.answer->>'value')::numeric, 0), 0), 100));
  elsif _t = 'question' then
    if length(btrim(coalesce(new.answer->>'text', ''))) not between 1 and 300 then raise exception 'Write a reply (up to 300 characters)'; end if;
    new.answer := jsonb_build_object('text', btrim(new.answer->>'text'));
  elsif _t = 'countdown' then
    new.answer := jsonb_build_object('remind', true);
  else
    raise exception 'This sticker takes no answers';
  end if;
  if _t = 'question' then
    perform _notify(_owner, new.user_id, 'sticker', new.post_id, new.post_id, 'answered your question: ' || (new.answer->>'text'));
  end if;
  return new;
end $$;
drop trigger if exists check_sticker_answer on public.story_sticker_responses;
create trigger check_sticker_answer before insert on public.story_sticker_responses
  for each row execute function public._check_sticker_answer();

-- Results: the story's author always; others once they have answered (like Instagram).
create or replace function public.story_sticker_results(_post uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _owner uuid; _s jsonb; _mine jsonb;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  select user_id, story_sticker into _owner, _s from posts where id = _post;
  if _s is null then return null; end if;
  select answer into _mine from story_sticker_responses where post_id = _post and user_id = _uid;
  if _owner <> _uid and _mine is null and (_s->>'type') <> 'add_yours' then
    return jsonb_build_object('mine', null);
  end if;
  return jsonb_build_object(
    'mine', _mine,
    'total', (select count(*) from story_sticker_responses where post_id = _post),
    'counts', (select coalesce(jsonb_object_agg(c, n), '{}'::jsonb) from (
        select answer->>'choice' c, count(*) n from story_sticker_responses where post_id = _post and answer ? 'choice' group by 1) x),
    'average', (select round(avg((answer->>'value')::numeric)) from story_sticker_responses where post_id = _post and answer ? 'value'),
    'joined', case when (_s->>'type') = 'add_yours' then (
        select count(*) from posts where media_type = 'story' and story_sticker->>'root' = coalesce(_s->>'root', _post::text)) end
  );
end $$;

-- ---------------------------------------------------------------- message requests
create table if not exists public.dm_request_choices (
  owner_id uuid not null references auth.users(id) on delete cascade,
  other_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('accepted','deleted')),
  updated_at timestamptz not null default now(),
  primary key (owner_id, other_id)
);
alter table public.dm_request_choices enable row level security;
drop policy if exists "Your own request choices" on public.dm_request_choices;
create policy "Your own request choices" on public.dm_request_choices for all to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- ---------------------------------------------------------------- GIFs and vanish mode in messages
alter table public.messages drop constraint if exists messages_media_type_check;
alter table public.messages add constraint messages_media_type_check
  check (media_type = any (array['image','video','audio','post','reel','ppv','gif']));
alter table public.messages add column if not exists vanish boolean not null default false;

-- Vanish mode is on for a chat while either person has it switched on.
create table if not exists public.dm_vanish_mode (
  owner_id uuid not null references auth.users(id) on delete cascade,
  other_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, other_id)
);
alter table public.dm_vanish_mode enable row level security;
drop policy if exists "Both people see vanish mode" on public.dm_vanish_mode;
create policy "Both people see vanish mode" on public.dm_vanish_mode for select to authenticated
  using (owner_id = auth.uid() or other_id = auth.uid());
drop policy if exists "Turn vanish mode on" on public.dm_vanish_mode;
create policy "Turn vanish mode on" on public.dm_vanish_mode for insert to authenticated
  with check (owner_id = auth.uid() and other_id <> auth.uid());
drop policy if exists "Either person turns it off" on public.dm_vanish_mode;
create policy "Either person turns it off" on public.dm_vanish_mode for delete to authenticated
  using (owner_id = auth.uid() or other_id = auth.uid());

-- Seen vanish-mode messages disappear once you leave the chat.
create or replace function public.clear_vanish_messages(_other uuid)
returns int language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _n int;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  delete from messages
   where vanish and read
     and ((sender_id = _uid and receiver_id = _other) or (sender_id = _other and receiver_id = _uid));
  get diagnostics _n = row_count;
  return _n;
end $$;

alter table public.post_comments add column if not exists gif_url text;
alter table public.post_comments drop constraint if exists post_comments_gif_url_check;
alter table public.post_comments add constraint post_comments_gif_url_check
  check (gif_url is null or (gif_url ~ '^https://' and length(gif_url) <= 500));

-- ---------------------------------------------------------------- collab posts
create table if not exists public.post_collaborators (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','accepted')),
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index if not exists post_collaborators_user_idx on public.post_collaborators (user_id) where status = 'accepted';
alter table public.post_collaborators enable row level security;
drop policy if exists "See collaborators" on public.post_collaborators;
create policy "See collaborators" on public.post_collaborators for select to authenticated
  using ((status = 'accepted' and exists (select 1 from public.posts p where p.id = post_id))
         or user_id = auth.uid()
         or exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid()));
drop policy if exists "Invite collaborators" on public.post_collaborators;
create policy "Invite collaborators" on public.post_collaborators for insert to authenticated
  with check (status = 'pending' and user_id <> auth.uid()
    and exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid() and p.media_type <> 'story')
    and not exists (select 1 from public.user_blocks b where (b.blocker_id = user_id and b.blocked_id = auth.uid())
                                                         or (b.blocker_id = auth.uid() and b.blocked_id = user_id)));
drop policy if exists "Accept an invite" on public.post_collaborators;
create policy "Accept an invite" on public.post_collaborators for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and status = 'accepted');
drop policy if exists "Leave or remove a collab" on public.post_collaborators;
create policy "Leave or remove a collab" on public.post_collaborators for delete to authenticated
  using (user_id = auth.uid() or exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid()));

create or replace function public._post_collab()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _owner uuid;
begin
  select user_id into _owner from posts where id = coalesce(new.post_id, old.post_id);
  if tg_op = 'INSERT' then
    if (select count(*) from post_collaborators where post_id = new.post_id) >= 3 then
      raise exception 'You can invite up to 3 collaborators';
    end if;
    perform _notify(new.user_id, _owner, 'collab', new.post_id, new.post_id, 'invited you to collaborate on a post');
  elsif tg_op = 'UPDATE' then
    if new.post_id <> old.post_id or new.user_id <> old.user_id then raise exception 'Not allowed'; end if;
    if new.status = 'accepted' and old.status = 'pending' then
      delete from notifications where user_id = new.user_id and type = 'collab' and ref_id = new.post_id;
      perform _notify(_owner, new.user_id, 'collab_accept', new.post_id, new.post_id, 'accepted your invite to collaborate');
    end if;
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists post_collab_ins on public.post_collaborators;
create trigger post_collab_ins before insert or update on public.post_collaborators
  for each row execute function public._post_collab();

-- ---------------------------------------------------------------- hashtag follows
create table if not exists public.hashtag_follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  tag text not null check (tag ~ '^[a-z0-9_]{1,60}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, tag)
);
alter table public.hashtag_follows enable row level security;
drop policy if exists "Your hashtag follows" on public.hashtag_follows;
create policy "Your hashtag follows" on public.hashtag_follows for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create or replace function public.hashtag_follower_count(_tag text)
returns int language sql stable security definer set search_path to 'public' as $$
  select count(*)::int from hashtag_follows where tag = lower(_tag)
$$;

-- ---------------------------------------------------------------- shopping
create table if not exists public.shop_products (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 80),
  description text check (description is null or char_length(description) <= 500),
  price_kes integer not null check (price_kes between 1 and 10000000),
  image_url text not null check (image_url ~ '^https://' and length(image_url) <= 500),
  link_url text check (link_url is null or (link_url ~ '^https://' and length(link_url) <= 300)),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index if not exists shop_products_user_idx on public.shop_products (user_id, created_at desc);
alter table public.shop_products enable row level security;
drop policy if exists "Anyone signed in sees products" on public.shop_products;
create policy "Anyone signed in sees products" on public.shop_products for select to authenticated
  using (active or user_id = auth.uid());
drop policy if exists "Sellers add products" on public.shop_products;
create policy "Sellers add products" on public.shop_products for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "Sellers edit products" on public.shop_products;
create policy "Sellers edit products" on public.shop_products for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Sellers remove products" on public.shop_products;
create policy "Sellers remove products" on public.shop_products for delete to authenticated using (user_id = auth.uid());

create table if not exists public.post_products (
  post_id uuid not null references public.posts(id) on delete cascade,
  product_id uuid not null references public.shop_products(id) on delete cascade,
  primary key (post_id, product_id)
);
alter table public.post_products enable row level security;
drop policy if exists "See product tags" on public.post_products;
create policy "See product tags" on public.post_products for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
drop policy if exists "Tag your own products" on public.post_products;
create policy "Tag your own products" on public.post_products for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid())
          and exists (select 1 from public.shop_products s where s.id = product_id and s.user_id = auth.uid()));
drop policy if exists "Untag products" on public.post_products;
create policy "Untag products" on public.post_products for delete to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and p.user_id = auth.uid()));
create or replace function public._post_products_limit()
returns trigger language plpgsql set search_path to 'public' as $$
begin
  if (select count(*) from post_products where post_id = new.post_id) >= 5 then
    raise exception 'You can tag up to 5 products in a post';
  end if;
  return new;
end $$;
drop trigger if exists post_products_limit on public.post_products;
create trigger post_products_limit before insert on public.post_products
  for each row execute function public._post_products_limit();

notify pgrst, 'reload schema';
