-- Reorder profile grid: the owner drags posts into a custom order.
-- grid_order is the position among the owner's unpinned posts (0 = first). Posts without one are new
-- since the last reorder and show first, newest first, like a normal profile. Pinned posts still lead.
alter table public.posts add column if not exists grid_order integer;
alter table public.posts drop constraint if exists posts_grid_order_range;
alter table public.posts add constraint posts_grid_order_range check (grid_order is null or grid_order between 0 and 100000);

-- Saves a whole order in one call: _ids is the owner's posts from first to last.
-- An empty list puts the grid back to newest first. Only the caller's own posts are ever touched.
create or replace function public.set_grid_order(_ids uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if _ids is null or cardinality(_ids) = 0 then
    update public.posts set grid_order = null where user_id = me and grid_order is not null;
    return;
  end if;
  if cardinality(_ids) > 1000 then raise exception 'Too many posts to reorder at once' using errcode = '22023'; end if;
  if cardinality(_ids) <> (select count(distinct x) from unnest(_ids) as x) then
    raise exception 'The same post is listed twice' using errcode = '22023';
  end if;
  update public.posts p set grid_order = o.ord::integer - 1
    from unnest(_ids) with ordinality as o(id, ord)
   where p.id = o.id and p.user_id = me;
end $$;

revoke all on function public.set_grid_order(uuid[]) from public, anon;
grant execute on function public.set_grid_order(uuid[]) to authenticated;
