-- Live: a like count everyone sees, and the Cloudflare session a crowded Live is watched through.
alter table public.live_streams add column if not exists likes bigint not null default 0;
alter table public.live_streams add column if not exists sfu_session text;

create or replace function public.live_like(_stream uuid, _n integer default 1)
returns bigint language plpgsql security definer set search_path = public as $$
declare total bigint;
begin
  if auth.uid() is null then raise exception 'Sign in to like a Live'; end if;
  update public.live_streams set likes = likes + least(greatest(coalesce(_n, 1), 1), 30)
   where id = _stream and status = 'live' returning likes into total;
  return total;
end $$;
revoke all on function public.live_like(uuid, integer) from public, anon;
grant execute on function public.live_like(uuid, integer) to authenticated;
