-- Blend: a private shared reel feed for two people, built from reels each of them liked or saved.
-- Opt-in: the other person has to accept. Either person can leave, which deletes the Blend.
-- The feed never says whose taste a reel came from; it only marks reels both of them like.

create table if not exists public.blends (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  invited_by uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active')),
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  check (user_a < user_b),                         -- one row per pair, whoever invited
  check (invited_by = user_a or invited_by = user_b),
  unique (user_a, user_b)
);
create index if not exists blends_user_b on public.blends (user_b);

alter table public.blends enable row level security;
revoke all on public.blends from anon, authenticated;
grant select on public.blends to authenticated;
drop policy if exists "Blend members can read" on public.blends;
create policy "Blend members can read" on public.blends for select to authenticated
  using (auth.uid() in (user_a, user_b));

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'follow','like','comment','mention','message','reel_like','follow_request','follow_accept',
  'collab','collab_accept','sticker','map_share','blend_invite','blend_accept'
]));

create or replace function public._blend_notify(_to uuid, _from uuid, _type text, _ref uuid, _body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into public.notifications (user_id, actor_id, type, ref_id, body) values (_to, _from, _type, _ref, _body);
exception when others then null;   -- an alert failing never blocks the change
end $$;
revoke all on function public._blend_notify(uuid, uuid, text, uuid, text) from public, anon, authenticated;

create or replace function public.invite_blend(_user uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); a uuid; b uuid; bid uuid;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if _user is null or _user = me then raise exception 'Pick someone else' using errcode = '22023'; end if;
  if exists (select 1 from public.user_blocks x where (x.blocker_id = me and x.blocked_id = _user) or (x.blocker_id = _user and x.blocked_id = me)) then
    raise exception 'You can''t start a Blend with this person' using errcode = '42501';
  end if;
  if not exists (select 1 from public.follows f where (f.follower_id = me and f.following_id = _user) or (f.follower_id = _user and f.following_id = me)) then
    raise exception 'Follow each other first to start a Blend' using errcode = '42501';
  end if;
  a := least(me, _user); b := greatest(me, _user);
  if exists (select 1 from public.blends where user_a = a and user_b = b) then
    raise exception 'You already have a Blend with this person' using errcode = '23505';
  end if;
  insert into public.blends (user_a, user_b, invited_by) values (a, b, me) returning id into bid;
  perform public._blend_notify(_user, me, 'blend_invite', bid, 'invited you to a Blend.');
  return bid;
end $$;

create or replace function public.answer_blend(_id uuid, _accept boolean) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.blends;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select * into r from public.blends where id = _id and status = 'pending' and me in (user_a, user_b) and invited_by <> me;
  if not found then raise exception 'There is no invite to answer' using errcode = '42501'; end if;
  if _accept then
    update public.blends set status = 'active', answered_at = now() where id = _id;
    perform public._blend_notify(r.invited_by, me, 'blend_accept', _id, 'accepted your Blend invite.');
  else
    delete from public.blends where id = _id;
  end if;
end $$;

create or replace function public.leave_blend(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  delete from public.blends where id = _id and auth.uid() in (user_a, user_b);
end $$;

-- The mixed feed. Candidates are reels either member liked or saved (their most recent 200 each).
-- A reel is used only if BOTH members could already see it, so Blend never exposes anything new.
-- Reels by either member are left out. Rounds alternate between shared likes and each person's own likes.
create or replace function public.blend_feed(_id uuid, _limit integer default 20, _offset integer default 0)
returns table (id uuid, user_id uuid, video_url text, thumbnail_url text, caption text, likes_count integer, created_at timestamptz, both_like boolean)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); b public.blends;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select * into b from public.blends x where x.id = _id and x.status = 'active' and me in (x.user_a, x.user_b);
  if not found then raise exception 'This Blend is not active' using errcode = '42501'; end if;
  _limit := least(greatest(coalesce(_limit, 20), 1), 50);
  _offset := greatest(coalesce(_offset, 0), 0);
  return query
  with sig as (
    select * from (
      select s.reel_id, s.uid, s.at, row_number() over (partition by s.uid order by s.at desc) rn from (
        select l.reel_id, l.user_id uid, l.created_at at from public.reel_likes l where l.user_id in (b.user_a, b.user_b)
        union all
        select v.reel_id, v.user_id, v.created_at from public.reel_saves v where v.user_id in (b.user_a, b.user_b)
      ) s
    ) t where t.rn <= 200
  ), cand as (
    select g.reel_id, count(distinct g.uid) as members, max(g.at) as last_at
    from sig g group by g.reel_id
  ), ok as (
    select r.*, c.members, c.last_at
    from cand c join public.reels r on r.id = c.reel_id
    where r.user_id not in (b.user_a, b.user_b)
      and r.sensitivity < 2
      and not (r.is_trial and r.trial_shared_at is null)
      and not exists (select 1 from public.user_blocks k where (k.blocker_id in (b.user_a, b.user_b) and k.blocked_id = r.user_id) or (k.blocked_id in (b.user_a, b.user_b) and k.blocker_id = r.user_id))
      and (select bool_and(
             (not coalesce((select p.is_private from public.profiles p where p.user_id = r.user_id), false) or exists (select 1 from public.follows f where f.follower_id = m and f.following_id = r.user_id))
             and (coalesce(r.visibility, 'public') = 'public' or (r.visibility = 'followers' and exists (select 1 from public.follows f where f.follower_id = m and f.following_id = r.user_id)))
           ) from unnest(array[b.user_a, b.user_b]) m)
  ), ranked as (
    select o.*, row_number() over (partition by (o.members >= 2) order by o.last_at desc) as rn from ok o
  )
  select k.id, k.user_id, k.video_url, k.thumbnail_url, k.caption, k.likes_count, k.created_at, (k.members >= 2)
  from ranked k
  order by k.rn, md5(k.id::text || _id::text)
  limit _limit offset _offset;
end $$;

revoke all on function public.invite_blend(uuid), public.answer_blend(uuid, boolean), public.leave_blend(uuid), public.blend_feed(uuid, integer, integer) from public, anon;
grant execute on function public.invite_blend(uuid), public.answer_blend(uuid, boolean), public.leave_blend(uuid), public.blend_feed(uuid, integer, integer) to authenticated;
