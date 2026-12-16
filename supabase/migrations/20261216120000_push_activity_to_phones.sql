-- Phone notifications for activity (likes, comments, follows, mentions…) and wallet alerts, delivered by
-- notify-message through Firebase so they arrive even when the app is completely closed.
create or replace function public.push_notification_row()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _s text;
begin
  if new.type = 'message' or new.actor_id is null or new.actor_id = new.user_id then return new; end if; -- messages push on their own
  if not exists (select 1 from public.push_tokens where user_id = new.user_id) then return new; end if;
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(
    url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')),
    body := jsonb_build_object('notification', new.id));
  return new;
exception when others then return new; -- never block a like or follow because a push failed
end $$;
revoke all on function public.push_notification_row() from public, anon, authenticated;

drop trigger if exists trg_push_notification_row on public.notifications;
create trigger trg_push_notification_row after insert on public.notifications
  for each row execute function public.push_notification_row();

-- Wallet alerts went to web browsers only; send them to the phone app too.
create or replace function public.trg_push_wallet()
returns trigger language plpgsql security definer set search_path to 'public' as $$
declare _title text; _body text; _s text;
begin
  if new.type in ('receive','topup') and coalesce(new.note,'') not like 'Withdrawal%' then
    _title := case when new.type = 'topup' then 'Top-up successful' else 'You received money' end;
    _body := 'KES ' || to_char(new.amount, 'FM999,999,990.00') || coalesce(' · ' || nullif(new.note,''), '');
    perform public.notify_push(new.user_id, _title, _body, '/wallet');
    begin
      if exists (select 1 from public.push_tokens where user_id = new.user_id) then
        select value into _s from public.app_private where key = 'push_secret';
        perform net.http_post(
          url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
          headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')),
          body := jsonb_build_object('alert', jsonb_build_object('user', new.user_id, 'title', _title, 'body', _body, 'url', '/wallet')));
      end if;
    exception when others then null;
    end;
  end if;
  return new;
end $$;
