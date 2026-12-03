-- Aurora Calls: per-person call permissions and a log of calls Aurora placed or answered.
create table if not exists public.call_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  master_enabled boolean not null default false,
  inbound_mode text not null default 'off' check (inbound_mode in ('off','screen_unknowns','auto_answer_when_busy','vip_only')),
  outbound_require_confirmation boolean not null default true,
  approved_contacts jsonb not null default '[]'::jsonb,
  persona_prompt text not null default '' check (length(persona_prompt) <= 1200),
  forward_number text,                 -- where real calls are passed to when Aurora should not answer
  inbound_number text,                 -- the Vapi/Twilio number people ring; used to find this person's rules
  busy_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.call_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  direction text not null check (direction in ('outbound','inbound')),
  mode text not null default 'in_app' check (mode in ('in_app','carrier')),
  contact_name text,
  contact_number text,
  objective text,
  status text not null default 'queued',
  transcript jsonb not null default '[]'::jsonb,   -- [{ who: 'aurora'|'them'|'you', text, at }]
  summary text,                                    -- bullet points and action items
  provider_call_id text,
  control_url text,                                -- server-only: never selected by the app
  started_at timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists call_logs_user_started on public.call_logs (user_id, started_at desc);
create index if not exists call_logs_provider on public.call_logs (provider_call_id);

alter table public.call_settings enable row level security;
alter table public.call_logs enable row level security;

create policy "own call settings" on public.call_settings for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
-- a person can read and add to their own log (in-app calls are logged from the app); carrier calls are written by the functions
create policy "read own call logs" on public.call_logs for select to authenticated using (auth.uid() = user_id);
create policy "add own in-app call logs" on public.call_logs for insert to authenticated with check (auth.uid() = user_id and mode = 'in_app');
create policy "update own in-app call logs" on public.call_logs for update to authenticated using (auth.uid() = user_id and mode = 'in_app') with check (auth.uid() = user_id and mode = 'in_app');
create policy "delete own call logs" on public.call_logs for delete to authenticated using (auth.uid() = user_id);

-- keep the server-only control link out of reach of the app even for the owner
revoke select on public.call_logs from authenticated, anon;
grant select (id, user_id, direction, mode, contact_name, contact_number, objective, status, transcript, summary, provider_call_id, started_at, ended_at) on public.call_logs to authenticated;
