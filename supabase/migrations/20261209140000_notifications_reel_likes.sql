-- Alerts for reel likes ("liked your reel"), removed again on unlike. Builds on 20261209120000_notifications.sql.

alter table public.notifications add column if not exists reel_id uuid references public.reels(id) on delete cascade;

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('follow', 'like', 'comment', 'mention', 'message', 'reel_like'));

create or replace function public._notif_reel_like() returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT' then
      insert into notifications (user_id, actor_id, type, reel_id, ref_id)
      select r.user_id, new.user_id, 'reel_like', new.reel_id, new.id
      from reels r where r.id = new.reel_id and r.user_id is distinct from new.user_id
      on conflict (user_id, type, ref_id) do nothing;
    else
      delete from notifications where type = 'reel_like' and ref_id = old.id;
    end if;
  exception when others then raise warning 'notifications (reel like): %', sqlerrm;
  end;
  return null;
end $$;

drop trigger if exists notif_reel_like on public.reel_likes;
create trigger notif_reel_like after insert or delete on public.reel_likes for each row execute function public._notif_reel_like();
