-- Remix for reels: a reel can be recorded side by side with, or right after, someone else's reel.
-- The original creator can turn Remix off per reel (allow_remix) and the new reel always credits them.
alter table public.reels add column if not exists allow_remix boolean not null default true;
alter table public.reels add column if not exists remix_of uuid references public.reels(id) on delete set null;
-- The credit outlives the original: it stays when the original reel is deleted.
alter table public.reels add column if not exists remix_credit_user uuid references auth.users(id) on delete set null;
alter table public.reels add column if not exists remix_mode text;
alter table public.reels drop constraint if exists reels_remix_mode_check;
alter table public.reels add constraint reels_remix_mode_check check (remix_mode is null or remix_mode in ('side_by_side','sequence'));
create index if not exists reels_remix_of_idx on public.reels (remix_of) where remix_of is not null;

-- The server decides who can be remixed and who gets the credit, so a client can't skip either.
create or replace function public.reels_check_remix() returns trigger
language plpgsql security definer set search_path = public as $$
declare o public.reels%rowtype;
begin
  if tg_op = 'UPDATE' then
    -- Remix details are fixed once posted. remix_of may only become null (the original was deleted).
    if new.remix_of is not null then new.remix_of := old.remix_of; end if;
    if new.remix_credit_user is not null then new.remix_credit_user := old.remix_credit_user; end if;  -- may only become null (the credited account was deleted)
    new.remix_mode := old.remix_mode;
    return new;
  end if;

  if new.remix_of is null then
    new.remix_credit_user := null;
    new.remix_mode := null;
    return new;
  end if;
  select * into o from public.reels where id = new.remix_of;
  if not found then raise exception 'That reel is not available to remix' using errcode = 'P0001'; end if;
  if o.allow_remix is not true and o.user_id <> new.user_id then raise exception 'The creator turned off Remix for this reel' using errcode = 'P0001'; end if;
  if o.user_id <> new.user_id then
    if o.visibility = 'followers' and not exists (select 1 from public.follows f where f.follower_id = new.user_id and f.following_id = o.user_id) then
      raise exception 'That reel is not available to remix' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.user_blocks b where (b.blocker_id = o.user_id and b.blocked_id = new.user_id) or (b.blocker_id = new.user_id and b.blocked_id = o.user_id)) then
      raise exception 'That reel is not available to remix' using errcode = 'P0001';
    end if;
  end if;
  new.remix_credit_user := o.user_id;
  new.remix_mode := coalesce(new.remix_mode, 'side_by_side');
  return new;
end $$;

drop trigger if exists reels_check_remix on public.reels;
create trigger reels_check_remix before insert or update on public.reels
  for each row execute function public.reels_check_remix();
