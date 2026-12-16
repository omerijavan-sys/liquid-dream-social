-- Admin tool: list media still on the old (locked) storage and repoint rows once a file is copied to R2.
create or replace function public.admin_old_media()
returns table(url text) language plpgsql stable security definer set search_path to '' as $$
declare c record;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  for c in select * from (values
    ('posts','media_url'),('posts','thumbnail_url'),('posts','music_art_url'),
    ('reels','video_url'),('reels','thumbnail_url'),('reels','music_art_url'),
    ('profiles','avatar_url'),('profiles','cover_url'),('chat_groups','avatar_url'),
    ('group_messages','media_url'),('messages','media_url'),('story_highlights','cover_url'),
    ('music_tracks','cover_url'),('music_tracks','audio_url'),('daily_drops','media_url'),
    ('market_listings','image_url'),('shop_products','image_url')) v(t, col)
  loop
    return query execute format('select distinct %I::text from public.%I where %I like %L', c.col, c.t, c.col, 'https://kfvoqwbfgptqrrkyhorj.supabase.co/%');
  end loop;
  return query select distinct m.u from public.posts p,
    lateral (select (regexp_matches(p.media_items::text, '(https://kfvoqwbfgptqrrkyhorj\.supabase\.co/[^"]+)', 'g'))[1] u) m
    where p.media_items::text like '%kfvoqwbfgptqrrkyhorj.supabase.co%';
end $$;

create or replace function public.admin_move_media(_old text, _new text)
returns integer language plpgsql security definer set search_path to '' as $$
declare c record; n integer := 0; k integer;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  if _old not like 'https://kfvoqwbfgptqrrkyhorj.supabase.co/%' or _new !~ '^https://[^\s]+$' then raise exception 'Bad urls'; end if;
  for c in select * from (values
    ('posts','media_url'),('posts','thumbnail_url'),('posts','music_art_url'),
    ('reels','video_url'),('reels','thumbnail_url'),('reels','music_art_url'),
    ('profiles','avatar_url'),('profiles','cover_url'),('chat_groups','avatar_url'),
    ('group_messages','media_url'),('messages','media_url'),('story_highlights','cover_url'),
    ('music_tracks','cover_url'),('music_tracks','audio_url'),('daily_drops','media_url'),
    ('market_listings','image_url'),('shop_products','image_url')) v(t, col)
  loop
    execute format('update public.%I set %I = $2 where %I = $1', c.t, c.col, c.col) using _old, _new;
    get diagnostics k = row_count; n := n + k;
  end loop;
  update public.posts set media_items = replace(media_items::text, _old, _new)::jsonb where media_items::text like '%' || _old || '%';
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;

revoke all on function public.admin_old_media() from public, anon;
revoke all on function public.admin_move_media(text, text) from public, anon;
grant execute on function public.admin_old_media() to authenticated;
grant execute on function public.admin_move_media(text, text) to authenticated;
