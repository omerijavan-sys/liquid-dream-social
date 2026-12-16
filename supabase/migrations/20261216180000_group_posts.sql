-- Groups can post on the feed. Only a group's admins may post as it; the post still belongs to the admin who posted it.
alter table public.posts add column if not exists group_id uuid references public.chat_groups(id) on delete set null;
create index if not exists posts_group_id_idx on public.posts(group_id) where group_id is not null;

create or replace function public.posts_group_admin_only() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.group_id is not null and (tg_op = 'INSERT' or new.group_id is distinct from old.group_id) then
    if not exists (select 1 from public.chat_group_members m where m.group_id = new.group_id and m.user_id = new.user_id and m.role = 'admin') then
      raise exception 'Only group admins can post as the group';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.posts_group_admin_only() from public, anon, authenticated;
drop trigger if exists trg_posts_group_admin_only on public.posts;
create trigger trg_posts_group_admin_only before insert or update of group_id on public.posts
  for each row execute function public.posts_group_admin_only();

-- Name and picture of groups that post on the feed (anyone signed in can see who a post is from; groups that never posted stay private).
create or replace function public.feed_group_cards(_ids uuid[])
returns table(id uuid, name text, avatar_url text, is_verified boolean)
language sql stable security definer set search_path to '' as $$
  select g.id, g.name, g.avatar_url, coalesce(g.is_verified, false)
  from public.chat_groups g
  where g.id = any(_ids) and auth.uid() is not null
    and exists (select 1 from public.posts p where p.group_id = g.id)
$$;
revoke all on function public.feed_group_cards(uuid[]) from public, anon;
grant execute on function public.feed_group_cards(uuid[]) to authenticated;

-- Groups you can post as (you're an admin of them).
create or replace function public.my_admin_groups()
returns table(id uuid, name text, avatar_url text)
language sql stable security definer set search_path to '' as $$
  select g.id, g.name, g.avatar_url from public.chat_groups g
  join public.chat_group_members m on m.group_id = g.id
  where m.user_id = auth.uid() and m.role = 'admin'
  order by g.name
$$;
revoke all on function public.my_admin_groups() from public, anon;
grant execute on function public.my_admin_groups() to authenticated;
