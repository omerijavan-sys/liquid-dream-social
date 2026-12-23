-- VeriPulse AI labels on posts and reels.
-- When someone posts a photo or video, the app runs VeriPulse's checks on their phone (AI-tool tags in the original
-- file, plus VeriPulse's AI-image model) and saves the result here. Posts then show "AI content" or
-- "Verified by VeriPulse" at the top; nothing shows while the check runs, when it's unsure, or when it failed.
--
-- The result can only be saved once, by the post's owner, through set_ai_check(), within 6 hours of posting.
-- It can't be written on insert or through a plain update, and it is cleared if the post's media changes.

alter table public.posts add column if not exists ai_verdict text check (ai_verdict in ('ai', 'clear', 'unsure'));
alter table public.posts add column if not exists ai_score real;              -- VeriPulse model's probability of AI, 0 to 1
alter table public.posts add column if not exists ai_checked_at timestamptz;

alter table public.reels add column if not exists ai_verdict text check (ai_verdict in ('ai', 'clear', 'unsure'));
alter table public.reels add column if not exists ai_score real;
alter table public.reels add column if not exists ai_checked_at timestamptz;

-- Keeps the three columns out of reach of normal inserts and updates.
create or replace function public.guard_ai_check()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _media_changed boolean := false;
begin
  -- set_ai_check() below, and server-side jobs (service role, media moves), pass straight through.
  if current_setting('primegram.ai_check', true) = '1'
     or coalesce(auth.role(), '') not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.ai_verdict := null; new.ai_score := null; new.ai_checked_at := null;
    return new;
  end if;
  if tg_table_name = 'posts' then
    _media_changed := new.media_url is distinct from old.media_url or new.media_items::text is distinct from old.media_items::text;
  elsif tg_table_name = 'reels' then
    _media_changed := new.video_url is distinct from old.video_url;
  end if;
  if _media_changed then
    new.ai_verdict := null; new.ai_score := null; new.ai_checked_at := null;
  else
    new.ai_verdict := old.ai_verdict; new.ai_score := old.ai_score; new.ai_checked_at := old.ai_checked_at;
  end if;
  return new;
end $$;

drop trigger if exists guard_ai_check on public.posts;
create trigger guard_ai_check before insert or update on public.posts
  for each row execute function public.guard_ai_check();
drop trigger if exists guard_ai_check on public.reels;
create trigger guard_ai_check before insert or update on public.reels
  for each row execute function public.guard_ai_check();

-- Saves the phone's VeriPulse result for the caller's own new post or reel. Returns true when saved.
create or replace function public.set_ai_check(_kind text, _id uuid, _verdict text, _score real)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _n int;
begin
  if _uid is null or _kind not in ('post', 'reel') or _verdict not in ('ai', 'clear', 'unsure') then
    return false;
  end if;
  if _score is not null and (_score < 0 or _score > 1 or _score <> _score) then
    _score := null;
  end if;
  perform set_config('primegram.ai_check', '1', true);
  if _kind = 'post' then
    update public.posts set ai_verdict = _verdict, ai_score = _score, ai_checked_at = now()
      where id = _id and user_id = _uid and ai_verdict is null and media_url is not null
        and media_type in ('image', 'video') and created_at > now() - interval '6 hours';
  else
    update public.reels set ai_verdict = _verdict, ai_score = _score, ai_checked_at = now()
      where id = _id and user_id = _uid and ai_verdict is null and created_at > now() - interval '6 hours';
  end if;
  get diagnostics _n = row_count;
  perform set_config('primegram.ai_check', '0', true);
  return _n > 0;
end $$;

revoke all on function public.set_ai_check(text, uuid, text, real) from public, anon;
grant execute on function public.set_ai_check(text, uuid, text, real) to authenticated;

notify pgrst, 'reload schema';
