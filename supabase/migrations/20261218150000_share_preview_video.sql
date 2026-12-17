-- Adds the direct video address and @username to share_preview, so /post/:id previews can carry og:video tags.
-- (Same privacy rules as before: only fully public, non-adult, non-private content is ever returned.)
-- Original header: Link previews for shared posts, reels and profiles: the preview page (api/share) asks this for the title, text and
-- picture to show when a link is pasted into WhatsApp, X, Telegram and so on.
-- It only ever returns things anyone could already see without an account, and never for:
--   private accounts, teen accounts, banned accounts, adult or sensitive content, paid or group posts, trial reels,
--   archived posts, or anything that isn't fully public.
-- Everything else gets a generic preview (this function returns null).

create or replace function public.share_preview(_kind text, _id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid; cap text; img text; vid boolean := false; vurl text; pr record; label text;
begin
  if _kind = 'post' then
    select p.user_id, p.caption, case when p.media_type = 'image' then coalesce(p.thumbnail_url, p.media_url) else p.thumbnail_url end,
           case when p.media_type = 'video' then p.media_url else null end
      into uid, cap, img, vurl
      from public.posts p
     where p.id = _id and p.visibility = 'public' and not p.is_adult and p.sensitivity = 0
       and p.ppv_item_id is null and p.group_id is null and p.archived_at is null;
    if uid is null then return null; end if;
  elsif _kind = 'reel' then
    select r.user_id, r.caption, r.thumbnail_url, r.video_url into uid, cap, img, vurl
      from public.reels r
     where r.id = _id and r.visibility = 'public' and r.sensitivity = 0 and not r.is_trial;
    if uid is null then return null; end if;
    vid := true;
  elsif _kind = 'profile' then
    uid := _id;
  else
    return null;
  end if;

  select pr2.username, pr2.display_name, pr2.avatar_url, pr2.bio, pr2.is_private into pr from public.profiles pr2 where pr2.user_id = uid;
  if not found or pr.is_private then return null; end if;
  if exists (select 1 from public.user_bans b where b.user_id = uid and (b.expires_at is null or b.expires_at > now())) then return null; end if;
  if exists (select 1 from public.user_birthdates d where d.user_id = uid and d.date_of_birth > current_date - interval '18 years') then return null; end if;

  label := coalesce(nullif(pr.display_name, ''), pr.username, 'Someone');
  if _kind = 'profile' then
    return jsonb_build_object('kind', _kind, 'title', label || ' (@' || coalesce(pr.username, '') || ') on Primegram X',
      'description', coalesce(nullif(left(pr.bio, 200), ''), 'See ' || label || '''s posts and reels on Primegram X.'), 'image', pr.avatar_url);
  end if;
  return jsonb_build_object('kind', _kind,
    'title', label || case when vid then '''s reel' else ' on Primegram X' end,
    'description', coalesce(nullif(left(cap, 200), ''), case when vid then 'Watch this reel on Primegram X.' else 'See this post on Primegram X.' end),
    'image', coalesce(img, pr.avatar_url), 'video', vurl, 'username', pr.username);
end $$;
revoke all on function public.share_preview(text, uuid) from public;
grant execute on function public.share_preview(text, uuid) to anon, authenticated;
