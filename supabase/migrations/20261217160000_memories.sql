-- Memories ("on this day"): the signed-in person's own posts and reels from this calendar day in earlier years.
-- Strictly private: it only ever returns the caller's own rows, and never archived posts.
-- _dates is a list of month/day pairs (the app sends two on 28 February in a non-leap year, to include 29 February).
create or replace function public.memories_on_this_day(_month integer, _day integer, _year integer, _also_month integer default null, _also_day integer default null)
returns table (id uuid, kind text, media_url text, thumbnail_url text, caption text, created_at timestamptz, years_ago integer)
language sql stable security invoker set search_path = public as $$
  -- Days are matched in the person's own timezone (profiles.tz), so a post made at 01:30 in Nairobi counts as that day.
  with me as (
    select coalesce((select n.name from public.profiles p join pg_catalog.pg_timezone_names n on n.name = p.tz where p.user_id = auth.uid()), 'UTC') as tz
  ), mine as (
    select p.id, case when p.media_type = 'story' then 'story' else 'post' end as kind, p.media_url, p.thumbnail_url, p.caption, p.created_at
      from public.posts p where p.user_id = auth.uid() and p.archived_at is null and p.media_url is not null
    union all
    select r.id, 'reel', r.video_url, r.thumbnail_url, r.caption, r.created_at
      from public.reels r where r.user_id = auth.uid() and r.source_post_id is null and r.video_url is not null
  )
  select m.id, m.kind, m.media_url, m.thumbnail_url, m.caption, m.created_at, _year - extract(year from m.created_at at time zone me.tz)::integer
    from mine m cross join me
   where extract(year from m.created_at at time zone me.tz) < _year
     and ((extract(month from m.created_at at time zone me.tz) = _month and extract(day from m.created_at at time zone me.tz) = _day)
       or (_also_month is not null and extract(month from m.created_at at time zone me.tz) = _also_month and extract(day from m.created_at at time zone me.tz) = _also_day))
   order by m.created_at desc
   limit 40
$$;
revoke all on function public.memories_on_this_day(integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.memories_on_this_day(integer, integer, integer, integer, integer) to authenticated;
