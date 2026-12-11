-- Premium perks by tier (each tier includes the ones below it):
--   Standard (1): profile accent colour and avatar ring, premium like, chat wallpapers, premium reactions, Classic icons
--   Pro (2):      scheduled posts, links in stories, insights, HD uploads, Colour-glass icons
--   Max (3):      profile song, contact button, impersonation protection, priority support, Neon X icons
--   Ultra (4):    animated Founder ring, featured in search, Founder icons
-- Perks are checked here as well as in the app, so they can't be switched on by calling the API directly.

-- ---------------------------------------------------------------- profile customisation
alter table public.profiles add column if not exists profile_accent text;  -- '#RRGGBB'
alter table public.profiles add column if not exists profile_ring text;    -- tier · aurora · sunset · ocean · neon · founder
alter table public.profiles add column if not exists profile_song jsonb;   -- { title, artist, url, artwork }
alter table public.profiles add column if not exists contact_email text;
alter table public.profiles add column if not exists contact_phone text;

create or replace function public.guard_premium_profile()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _lvl int;
begin
  if tg_op = 'UPDATE'
     and new.profile_accent is not distinct from old.profile_accent
     and new.profile_ring is not distinct from old.profile_ring
     and new.profile_song is not distinct from old.profile_song
     and new.contact_email is not distinct from old.contact_email
     and new.contact_phone is not distinct from old.contact_phone then
    return new;
  end if;
  _lvl := public.premium_level_of(new.user_id);
  -- Clearing a perk is always allowed; setting one needs the tier.
  if new.profile_accent is not null and (_lvl < 1 or new.profile_accent !~ '^#[0-9a-fA-F]{6}$') then
    new.profile_accent := case when tg_op = 'UPDATE' then old.profile_accent end;
  end if;
  if new.profile_ring is not null and (_lvl < 1 or new.profile_ring not in ('tier','aurora','sunset','ocean','neon','founder')
                                       or (new.profile_ring = 'founder' and _lvl < 4)) then
    new.profile_ring := case when tg_op = 'UPDATE' then old.profile_ring end;
  end if;
  if new.profile_song is not null and (_lvl < 3 or jsonb_typeof(new.profile_song) <> 'object'
       or length(new.profile_song::text) > 2000 or coalesce(new.profile_song->>'url', '') !~ '^https://') then
    new.profile_song := case when tg_op = 'UPDATE' then old.profile_song end;
  end if;
  if new.contact_email is not null and (_lvl < 3 or new.contact_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(new.contact_email) > 120) then
    new.contact_email := case when tg_op = 'UPDATE' then old.contact_email end;
  end if;
  if new.contact_phone is not null and (_lvl < 3 or new.contact_phone !~ '^\+?[0-9 ]{9,16}$') then
    new.contact_phone := case when tg_op = 'UPDATE' then old.contact_phone end;
  end if;
  return new;
end $$;
drop trigger if exists guard_premium_profile on public.profiles;
create trigger guard_premium_profile before insert or update on public.profiles
  for each row execute function public.guard_premium_profile();

-- ---------------------------------------------------------------- scheduled posts and story links (Pro)
alter table public.posts add column if not exists link_url text;

create or replace function public.guard_premium_post()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _lvl int := public.premium_level_of(new.user_id);
begin
  -- A post dated in the future is a scheduled post: Pro and up, at most 30 days ahead.
  if tg_op = 'INSERT' then
    if new.created_at > now() + interval '1 minute' and (_lvl < 2 or new.created_at > now() + interval '30 days') then
      new.created_at := now();
    end if;
  elsif new.created_at is distinct from old.created_at then
    -- Only a post that hasn't gone out yet can be rescheduled (or posted now).
    if not (old.created_at > now() and _lvl >= 2 and new.created_at <= now() + interval '30 days') then
      new.created_at := old.created_at;
    elsif new.created_at < now() then
      new.created_at := now();
    end if;
  end if;
  -- Link stickers on stories.
  if new.link_url is not null and (new.media_type <> 'story' or _lvl < 2 or new.link_url !~ '^https://\S{3,}$' or length(new.link_url) > 300) then
    new.link_url := case when tg_op = 'UPDATE' then old.link_url end;
  end if;
  return new;
end $$;
drop trigger if exists guard_premium_post on public.posts;
create trigger guard_premium_post before insert or update on public.posts
  for each row execute function public.guard_premium_post();

-- Scheduled posts stay invisible to everyone but their author until their time comes.
drop policy if exists "Scheduled posts stay hidden" on public.posts;
create policy "Scheduled posts stay hidden" on public.posts as restrictive for select
  using (created_at <= now() or user_id = auth.uid());

-- ---------------------------------------------------------------- insights (Pro)
create table if not exists public.profile_visits (
  profile_id uuid not null references auth.users(id) on delete cascade,
  viewer_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  primary key (profile_id, viewer_id, day)
);
alter table public.profile_visits enable row level security;
drop policy if exists "Record your own visit" on public.profile_visits;
create policy "Record your own visit" on public.profile_visits for insert to authenticated
  with check (viewer_id = auth.uid() and profile_id <> auth.uid());
-- No select policy: owners only see totals through my_insights, never who visited.

create or replace function public.my_insights(_days int default 30)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _since timestamptz; _d int := least(greatest(coalesce(_days, 30), 1), 90);
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  if public.premium_level_of(_uid) < 2 then raise exception 'Insights come with Primegram Premium Pro'; end if;
  _since := now() - make_interval(days => _d);
  return jsonb_build_object(
    'days', _d,
    'profile_visits', (select count(*) from profile_visits where profile_id = _uid and day >= _since::date),
    'followers_gained', (select count(*) from follows where following_id = _uid and created_at >= _since),
    'followers_total', (select count(*) from follows where following_id = _uid),
    'posts', (select count(*) from posts where user_id = _uid and media_type <> 'story' and created_at between _since and now()),
    'views', (select coalesce(sum(views_count), 0) from posts where user_id = _uid and created_at between _since and now())
             + (select coalesce(sum(views_count), 0) from reels where user_id = _uid and created_at >= _since),
    'likes', (select count(*) from post_likes l join posts p on p.id = l.post_id where p.user_id = _uid and l.created_at >= _since)
             + (select count(*) from reel_likes l join reels r on r.id = l.reel_id where r.user_id = _uid and l.created_at >= _since),
    'comments', (select count(*) from post_comments c join posts p on p.id = c.post_id where p.user_id = _uid and c.user_id <> _uid and c.created_at >= _since),
    'story_views', (select count(*) from story_views v join posts p on p.id = v.post_id where p.user_id = _uid and v.viewed_at >= _since),
    'daily_followers', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'n', n) order by d), '[]'::jsonb) from (
        select created_at::date d, count(*) n from follows where following_id = _uid and created_at >= _since group by 1) x),
    'top_posts', (select coalesce(jsonb_agg(t order by t.likes desc, t.views desc), '[]'::jsonb) from (
        select p.id, coalesce(p.thumbnail_url, p.media_url) as thumb, p.media_type, p.views_count as views,
               (select count(*) from post_likes l where l.post_id = p.id) as likes,
               (select count(*) from post_comments c where c.post_id = p.id) as comments
          from posts p where p.user_id = _uid and p.media_type <> 'story' and p.created_at between _since and now()
          order by likes desc, views desc limit 5) t)
  );
end $$;

-- ---------------------------------------------------------------- priority support (Max)
alter table public.support_tickets add column if not exists priority boolean not null default false;
create or replace function public.support_ticket_priority()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  new.priority := coalesce(public.premium_level_of(new.user_id) >= 3, false);
  return new;
end $$;
drop trigger if exists support_ticket_priority on public.support_tickets;
create trigger support_ticket_priority before insert on public.support_tickets
  for each row execute function public.support_ticket_priority();

-- ---------------------------------------------------------------- impersonation protection (Max)
-- Accounts whose name looks like a protected (Max or Ultra) member's: same letters once dots, digits,
-- underscores and spaces are taken out, or the same display name.
create or replace function public._name_key(_s text) returns text language sql immutable as $$
  select nullif(regexp_replace(lower(coalesce(_s, '')), '[^a-z]', '', 'g'), '')
$$;

create or replace function public.admin_impersonation_alerts()
returns table (protected_id uuid, protected_username text, lookalike_id uuid, lookalike_username text, lookalike_display_name text, lookalike_created_at timestamptz)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  return query
    with prot as (
      select p.user_id, p.username, p.display_name from profiles p
       where public.premium_level_of(p.user_id) >= 3
    )
    select pr.user_id, pr.username, o.user_id, o.username, o.display_name, o.created_at
      from prot pr join profiles o on o.user_id <> pr.user_id
     where (public._name_key(o.username) = public._name_key(pr.username)
            or public._name_key(o.display_name) = public._name_key(pr.display_name)
            or public._name_key(o.username) = public._name_key(pr.display_name))
       and public.premium_level_of(o.user_id) < 3
     order by o.created_at desc
     limit 200;
end $$;

-- How many lookalikes are being watched for the signed-in member (Max and up).
create or replace function public.my_impersonation_watch()
returns int language sql stable security definer set search_path to 'public' as $$
  select case when public.premium_level_of(auth.uid()) < 3 then 0 else (
    select count(*)::int from profiles me join profiles o on o.user_id <> me.user_id
     where me.user_id = auth.uid()
       and (public._name_key(o.username) = public._name_key(me.username)
            or public._name_key(o.display_name) = public._name_key(me.display_name))
  ) end
$$;

notify pgrst, 'reload schema';
