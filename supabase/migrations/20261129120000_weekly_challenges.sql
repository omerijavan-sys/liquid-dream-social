-- Weekly challenges: entries are posts/reels whose caption contains the challenge hashtag; ranked by likes.
create table if not exists public.challenges (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 3 and 80),
  description text check (char_length(description) <= 400),
  hashtag text not null check (hashtag ~ '^[A-Za-z0-9_]{3,30}$'),
  prize text check (char_length(prize) <= 120),
  starts_at timestamptz not null default now(),
  ends_at timestamptz not null default now() + interval '7 days',
  created_by uuid references auth.users(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);
create index if not exists idx_challenges_window on public.challenges (ends_at desc);
create index if not exists idx_challenges_created_by on public.challenges (created_by);
alter table public.challenges enable row level security;
create policy "Anyone signed in can see challenges" on public.challenges for select to authenticated using (true);
create policy "Admins create challenges" on public.challenges for insert to authenticated with check (public.has_role((select auth.uid()), 'admin'));
create policy "Admins edit challenges" on public.challenges for update to authenticated using (public.has_role((select auth.uid()), 'admin'));
create policy "Admins delete challenges" on public.challenges for delete to authenticated using (public.has_role((select auth.uid()), 'admin'));

create or replace function public.challenge_leaderboard(_challenge uuid, _limit int default 20)
returns table (kind text, id uuid, user_id uuid, username text, display_name text, avatar_url text, media_url text, thumbnail_url text, caption text, likes integer)
language sql stable security definer set search_path = public as $$
  with c as (select hashtag, starts_at, ends_at from challenges where id = _challenge)
  select * from (
    select 'post'::text, p.id, p.user_id, pr.username, pr.display_name, pr.avatar_url, p.media_url, p.thumbnail_url, p.caption, coalesce(p.likes_count,0)
    from posts p join c on true join profiles pr on pr.user_id = p.user_id
    where p.caption ilike '%#' || c.hashtag || '%' and p.created_at between c.starts_at and c.ends_at
      and coalesce(p.is_adult,false) = false and coalesce(p.visibility,'public') = 'public'
    union all
    select 'reel'::text, r.id, r.user_id, pr.username, pr.display_name, pr.avatar_url, r.video_url, r.thumbnail_url, r.caption, coalesce(r.likes_count,0)
    from reels r join c on true join profiles pr on pr.user_id = r.user_id
    where r.caption ilike '%#' || c.hashtag || '%' and r.created_at between c.starts_at and c.ends_at
      and coalesce(r.visibility,'public') = 'public'
  ) e order by 10 desc, 2 limit greatest(1, least(_limit, 50));
$$;
revoke all on function public.challenge_leaderboard(uuid, int) from public, anon;
grant execute on function public.challenge_leaderboard(uuid, int) to authenticated;
