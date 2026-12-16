-- Creator insights: reach, daily new viewers, when the audience is active, top posts and reels, and an adult age mix
-- that is only shown when enough people are behind it. Built from the existing viewer tables (one row per person per
-- post or reel), so it needs no new tracking. Everything is the signed-in creator's own data.

-- The signed-in creator's views (one row per person per post or reel) since a date, not counting their own.
create or replace function public._my_views(_since timestamptz)
returns table (viewer_id uuid, created_at timestamptz, kind text, item_id uuid)
language sql stable security definer set search_path = public as $$
  select pv.viewer_id, pv.created_at, 'post'::text, pv.post_id
    from public.post_viewers pv join public.posts p on p.id = pv.post_id
   where p.user_id = auth.uid() and pv.created_at >= _since and pv.viewer_id <> auth.uid()
  union all
  select rv.viewer_id, rv.created_at, 'reel'::text, rv.reel_id
    from public.reel_viewers rv join public.reels r on r.id = rv.reel_id
   where r.user_id = auth.uid() and rv.created_at >= _since and rv.viewer_id <> auth.uid()
$$;
revoke all on function public._my_views(timestamptz) from public, anon, authenticated;

create or replace function public.creator_insights(_days integer default 30, _tz text default 'Africa/Nairobi')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  me uuid := auth.uid();
  d integer := least(greatest(coalesce(_days, 30), 1), 90);
  tz text := case when exists (select 1 from pg_timezone_names n where n.name = _tz) then _tz else 'Africa/Nairobi' end;
  since timestamptz := now() - make_interval(days => d);
  v_reach integer; v_views integer; v_daily jsonb; v_hours jsonb; v_top jsonb; v_aud jsonb := null; v_followers integer; v_gained integer;
  adults integer;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;

  select count(distinct viewer_id), count(*) into v_reach, v_views from public._my_views(since);

  select coalesce(jsonb_agg(jsonb_build_object('day', g.day, 'views', coalesce(c.n, 0)) order by g.day), '[]'::jsonb) into v_daily
    from (select (now() at time zone tz)::date - s as day from generate_series(d - 1, 0, -1) s) g
    left join (select (created_at at time zone tz)::date as day, count(*) n from public._my_views(since) group by 1) c on c.day = g.day;

  select coalesce(jsonb_agg(coalesce(c.n, 0) order by h.hr), '[]'::jsonb) into v_hours
    from generate_series(0, 23) h(hr)
    left join (select extract(hour from created_at at time zone tz)::int hr, count(*) n from public._my_views(since) group by 1) c on c.hr = h.hr;

  select coalesce(jsonb_agg(t order by (t ->> 'views')::int desc), '[]'::jsonb) into v_top from (
    select jsonb_build_object('kind', x.kind, 'id', x.item_id, 'views', x.n,
             'caption', coalesce(p.caption, r.caption), 'thumb', coalesce(p.thumbnail_url, p.media_url, r.thumbnail_url)) t
      from (select kind, item_id, count(*)::int n from public._my_views(since) group by 1, 2 order by 3 desc limit 5) x
      left join public.posts p on x.kind = 'post' and p.id = x.item_id
      left join public.reels r on x.kind = 'reel' and r.id = x.item_id) q;

  -- Age mix: adults only. Teens are never broken out, and nothing is shown unless at least 20 adult viewers have a
  -- known age; a band with fewer than 5 people is folded into "Other".
  select count(distinct u.user_id) into adults
    from public._my_views(since) v join public.user_birthdates u on u.user_id = v.viewer_id
   where u.date_of_birth <= current_date - interval '18 years';
  if adults >= 20 then
    select jsonb_build_object('known', adults, 'bands', coalesce(jsonb_agg(jsonb_build_object('band', band, 'n', n) order by ord), '[]'::jsonb)) into v_aud from (
      select case when n >= 5 then band else 'Other' end as band, min(ord) as ord, sum(n)::int as n from (
        select case when a < 25 then '18-24' when a < 35 then '25-34' when a < 45 then '35-44' else '45+' end as band,
               case when a < 25 then 1 when a < 35 then 2 when a < 45 then 3 else 4 end as ord, count(*)::int as n
          from (select distinct u.user_id, extract(year from age(u.date_of_birth))::int as a
                  from public._my_views(since) v join public.user_birthdates u on u.user_id = v.viewer_id
                 where u.date_of_birth <= current_date - interval '18 years') ages
         group by 1, 2) bands
      group by 1) folded;
  end if;

  select count(*)::int, count(*) filter (where created_at >= since)::int into v_followers, v_gained from public.follows where following_id = me;

  return jsonb_build_object('days', d, 'reach', v_reach, 'views', v_views, 'daily', v_daily, 'hours', v_hours, 'top', v_top,
                            'audience', v_aud, 'followers', v_followers, 'followers_gained', v_gained);
end $$;
revoke all on function public.creator_insights(integer, text) from public, anon;
grant execute on function public.creator_insights(integer, text) to authenticated;
