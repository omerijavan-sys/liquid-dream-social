-- Push triggers prove they come from the database by sending the private push secret (checked by notify-message).
create or replace function public.notify_new_message() returns trigger language plpgsql security definer set search_path = public as $$
declare _s text;
begin
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')), body := jsonb_build_object('id', NEW.id));
  return NEW;
exception when others then return NEW;
end $$;
create or replace function public.notify_new_call() returns trigger language plpgsql security definer set search_path = public as $$
declare _s text;
begin
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')), body := jsonb_build_object('call', NEW.id));
  return NEW;
exception when others then return NEW;
end $$;
create or replace function public.notify_new_group_message() returns trigger language plpgsql security definer set search_path = public as $$
declare _s text;
begin
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/notify-message',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')), body := jsonb_build_object('group_msg', NEW.id));
  return NEW;
exception when others then return NEW;
end $$;
revoke execute on function public.notify_new_message() from public, anon, authenticated;
revoke execute on function public.notify_new_call() from public, anon, authenticated;
revoke execute on function public.notify_new_group_message() from public, anon, authenticated;
