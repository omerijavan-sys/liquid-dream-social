-- Real notifications for PrimeGram X and PrimeGram Elite (same database).
-- Rows are written only by the triggers below (never by the app), so nobody can fake an alert.
-- A failure here never blocks the like, comment, follow or message that caused it.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,   -- who sees it
  actor_id uuid references auth.users(id) on delete cascade,           -- who did it
  type text not null check (type in ('follow', 'like', 'comment', 'mention', 'message')),
  post_id uuid references public.posts(id) on delete cascade,
  ref_id uuid,                                                          -- the follow / like / comment / post / message row
  body text,
  read boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, type, ref_id)
);
create index if not exists notifications_user_time on public.notifications (user_id, created_at desc);
create index if not exists notifications_user_unread on public.notifications (user_id) where not read;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
grant update (read) on public.notifications to authenticated;

drop policy if exists "Own notifications: read" on public.notifications;
create policy "Own notifications: read" on public.notifications for select to authenticated using (user_id = auth.uid());
drop policy if exists "Own notifications: mark read" on public.notifications;
create policy "Own notifications: mark read" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists "Own notifications: delete" on public.notifications;
create policy "Own notifications: delete" on public.notifications for delete to authenticated using (user_id = auth.uid());

-- One alert, skipped when it would go to the person who caused it.
create or replace function public._notify(p_user uuid, p_actor uuid, p_type text, p_post uuid, p_ref uuid, p_body text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null or p_user = p_actor then return; end if;
  insert into notifications (user_id, actor_id, type, post_id, ref_id, body)
  values (p_user, p_actor, p_type, p_post, p_ref, left(p_body, 140))
  on conflict (user_id, type, ref_id) do nothing;
end $$;

-- @username mentions in a caption or comment (at most 10 people per text).
create or replace function public._notify_mentions(p_text text, p_actor uuid, p_post uuid, p_ref uuid)
returns void language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if p_text is null or position('@' in p_text) = 0 then return; end if;
  for r in
    select distinct p.user_id
    from (select lower(m[1]) as name from regexp_matches(p_text, '@([A-Za-z0-9_.]{2,30})', 'g') as m limit 20) t
    join profiles p on lower(p.username) = t.name
    limit 10
  loop
    perform _notify(r.user_id, p_actor, 'mention', p_post, p_ref, p_text);
  end loop;
end $$;

revoke execute on function public._notify(uuid, uuid, text, uuid, uuid, text) from public, anon, authenticated;
revoke execute on function public._notify_mentions(text, uuid, uuid, uuid) from public, anon, authenticated;

-- New follower
create or replace function public._notif_follow() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT' then perform _notify(new.following_id, new.follower_id, 'follow', null, new.id, null);
    else delete from notifications where type = 'follow' and ref_id = old.id; end if;
  exception when others then raise warning 'notifications (follow): %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists notif_follow on public.follows;
create trigger notif_follow after insert or delete on public.follows for each row execute function public._notif_follow();

-- Like (removed again on unlike)
create or replace function public._notif_like() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT' then
      perform _notify((select user_id from posts where id = new.post_id), new.user_id, 'like', new.post_id, new.id, null);
    else delete from notifications where type = 'like' and ref_id = old.id; end if;
  exception when others then raise warning 'notifications (like): %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists notif_like on public.post_likes;
create trigger notif_like after insert or delete on public.post_likes for each row execute function public._notif_like();

-- Comment, and mentions inside it
create or replace function public._notif_comment() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT' then
      perform _notify((select user_id from posts where id = new.post_id), new.user_id, 'comment', new.post_id, new.id, new.content);
      perform _notify_mentions(new.content, new.user_id, new.post_id, new.id);
    else delete from notifications where type in ('comment', 'mention') and ref_id = old.id; end if;
  exception when others then raise warning 'notifications (comment): %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists notif_comment on public.post_comments;
create trigger notif_comment after insert or delete on public.post_comments for each row execute function public._notif_comment();

-- Mentions in a new post's caption
create or replace function public._notif_post() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    perform _notify_mentions(new.caption, new.user_id, new.id, new.id);
  exception when others then raise warning 'notifications (post): %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists notif_post on public.posts;
create trigger notif_post after insert on public.posts for each row execute function public._notif_post();

-- Message: one unread alert per sender, updated with the latest message instead of piling up.
create or replace function public._notif_message() returns trigger language plpgsql security definer set search_path = public as $$
declare txt text := coalesce(nullif(new.content, ''), case when new.media_url is not null then 'Sent a photo' else 'Sent a message' end);
begin
  begin
    if new.receiver_id is null or new.receiver_id = new.sender_id then return null; end if;
    update notifications set body = left(txt, 140), ref_id = new.id, created_at = now()
      where user_id = new.receiver_id and actor_id = new.sender_id and type = 'message' and not read;
    if not found then perform _notify(new.receiver_id, new.sender_id, 'message', null, new.id, txt); end if;
  exception when others then raise warning 'notifications (message): %', sqlerrm;
  end;
  return null;
end $$;
drop trigger if exists notif_message on public.messages;
create trigger notif_message after insert on public.messages for each row execute function public._notif_message();

-- Live updates
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; when undefined_object then null;
end $$;
