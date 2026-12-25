-- App languages and video voice translation.
-- Both tables are shared caches: a phrase (or a video's speech) is translated once per language and reused by everyone.
-- Only the `translate` edge function (service role) writes them, so people can't plant fake translations.

create table if not exists public.ui_translations (
  lang text not null check (lang ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$'),
  src_hash text not null check (length(src_hash) = 64),
  src text not null check (length(src) <= 600),
  out text not null check (length(out) <= 1200),
  created_at timestamptz not null default now(),
  primary key (lang, src_hash)
);
alter table public.ui_translations enable row level security;
drop policy if exists "Anyone can read UI translations" on public.ui_translations;
create policy "Anyone can read UI translations" on public.ui_translations for select to anon, authenticated using (true);
revoke insert, update, delete on public.ui_translations from anon, authenticated;
grant select on public.ui_translations to anon, authenticated;

create table if not exists public.media_dubs (
  kind text not null check (kind in ('reel', 'post')),
  media_id uuid not null,
  lang text not null check (lang ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$'),
  captions jsonb not null default '[]'::jsonb check (jsonb_typeof(captions) = 'array'),
  source_lang text,
  created_at timestamptz not null default now(),
  primary key (kind, media_id, lang)
);
alter table public.media_dubs enable row level security;
-- You can read a video's translation only if you can see the video itself (the reels/posts policies decide).
drop policy if exists "Read dubs of videos you can see" on public.media_dubs;
create policy "Read dubs of videos you can see" on public.media_dubs for select to anon, authenticated using (
  (kind = 'reel' and exists (select 1 from public.reels r where r.id = media_id))
  or (kind = 'post' and exists (select 1 from public.posts p where p.id = media_id))
);
revoke insert, update, delete on public.media_dubs from anon, authenticated;
grant select on public.media_dubs to anon, authenticated;

-- A deleted video takes its translations with it.
create or replace function public._drop_media_dubs() returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from public.media_dubs where media_id = old.id and kind = tg_argv[0];
  return old;
end $$;
revoke all on function public._drop_media_dubs() from public, anon, authenticated;
drop trigger if exists drop_media_dubs on public.reels;
create trigger drop_media_dubs after delete on public.reels for each row execute function public._drop_media_dubs('reel');
drop trigger if exists drop_media_dubs on public.posts;
create trigger drop_media_dubs after delete on public.posts for each row execute function public._drop_media_dubs('post');
