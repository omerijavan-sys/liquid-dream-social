-- Video profile covers (Premium Pro and up).
-- A member picks a video, trims up to 10 seconds of it in the app, and that clip plays muted and looping
-- behind their profile header for everyone. Only the trimmed clip and a still frame (shown while it loads)
-- are uploaded. Like the other perks, the plan is checked here too, so it can't be switched on through the API.

alter table public.profiles add column if not exists cover_video_url text;     -- https URL of the trimmed clip (mp4)
alter table public.profiles add column if not exists cover_video_poster text;  -- https URL of a JPEG still from the clip

create or replace function public.guard_cover_video()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _lvl int;
begin
  if tg_op = 'UPDATE'
     and new.cover_video_url is not distinct from old.cover_video_url
     and new.cover_video_poster is not distinct from old.cover_video_poster then
    return new;
  end if;
  -- Clearing a video cover is always allowed; setting one needs Pro (level 2) or higher.
  if new.cover_video_url is null and new.cover_video_poster is null then
    return new;
  end if;
  _lvl := public.premium_level_of(new.user_id);
  if _lvl < 2
     or new.cover_video_url is null
     or new.cover_video_url !~ '^https://\S+$' or length(new.cover_video_url) > 500
     or (new.cover_video_poster is not null and (new.cover_video_poster !~ '^https://\S+$' or length(new.cover_video_poster) > 500)) then
    new.cover_video_url := case when tg_op = 'UPDATE' then old.cover_video_url end;
    new.cover_video_poster := case when tg_op = 'UPDATE' then old.cover_video_poster end;
  end if;
  return new;
end $$;

drop trigger if exists guard_cover_video on public.profiles;
create trigger guard_cover_video before insert or update on public.profiles
  for each row execute function public.guard_cover_video();

notify pgrst, 'reload schema';
