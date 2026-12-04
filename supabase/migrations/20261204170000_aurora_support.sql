-- Aurora answers direct messages sent to the official Primegram account and opens a support ticket when a person needs a human.
create table if not exists public.support_bot_settings (
  id int primary key default 1 check (id = 1),
  enabled boolean not null default true,
  official_user_id uuid,
  daily_limit int not null default 25 check (daily_limit between 1 and 200),
  extra_notes text not null default '',
  updated_at timestamptz not null default now()
);
insert into public.support_bot_settings (id, official_user_id)
  select 1, (select user_id from public.profiles where is_official and username = 'primegram' limit 1)
  on conflict (id) do nothing;

create table if not exists public.support_bot_log (
  id bigint generated always as identity primary key,
  user_id uuid not null,
  in_message_id uuid,
  reply_message_id uuid,
  action text not null,          -- replied | ticket | skipped_human | skipped_limit | skipped_off | error
  category text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists support_bot_log_user_time on public.support_bot_log (user_id, created_at desc);

alter table public.support_bot_settings enable row level security;
alter table public.support_bot_log enable row level security;
drop policy if exists "admins manage support bot" on public.support_bot_settings;
create policy "admins manage support bot" on public.support_bot_settings for all
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
drop policy if exists "admins read support bot log" on public.support_bot_log;
create policy "admins read support bot log" on public.support_bot_log for select using (public.has_role(auth.uid(), 'admin'));
revoke all on public.support_bot_log from anon, authenticated;
grant select on public.support_bot_log to authenticated;

-- Calls the edge function for each new message sent to the official account (same private-secret pattern as push alerts).
create or replace function public.trg_aurora_support() returns trigger language plpgsql security definer set search_path = public as $$
declare _s text; _o uuid; _on boolean;
begin
  select official_user_id, enabled into _o, _on from public.support_bot_settings where id = 1;
  if _o is null or not _on or new.receiver_id <> _o or new.sender_id = _o then return new; end if;
  select value into _s from public.app_private where key = 'push_secret';
  perform net.http_post(url := 'https://nrtvvddlnreqskzqksss.supabase.co/functions/v1/aurora-support',
    headers := jsonb_build_object('Content-Type','application/json','x-push-secret', coalesce(_s,'')), body := jsonb_build_object('id', new.id), timeout_milliseconds := 15000);
  return new;
exception when others then return new;
end $$;
revoke execute on function public.trg_aurora_support() from public, anon, authenticated;
drop trigger if exists trg_aurora_support on public.messages;
create trigger trg_aurora_support after insert on public.messages for each row execute function public.trg_aurora_support();
