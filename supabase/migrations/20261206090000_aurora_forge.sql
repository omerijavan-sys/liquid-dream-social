-- Aurora Forge: mini-apps, widgets and automations Aurora writes. Only people on the access list (and admins) can create or run them.
create table if not exists public.aurora_forge_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
alter table public.aurora_forge_access enable row level security;
revoke all on public.aurora_forge_access from anon, authenticated;

create or replace function public.aurora_can_forge(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select uid is not null and (
    exists (select 1 from public.aurora_forge_access a where a.user_id = uid)
    or exists (select 1 from public.user_roles r where r.user_id = uid and r.role = 'admin')
  );
$$;
revoke execute on function public.aurora_can_forge(uuid) from public, anon;
grant execute on function public.aurora_can_forge(uuid) to authenticated, service_role;

insert into public.aurora_forge_access (user_id)
  select user_id from public.profiles where username = 'razor_prime'
  on conflict do nothing;

create table if not exists public.aurora_modules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  slug text not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 60),
  name text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  category text not null check (category in ('widget','mini-app','automation','diagnostic')),
  code text not null check (char_length(code) between 20 and 60000),
  version int not null default 1,
  mounted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, slug)
);
create index if not exists aurora_modules_owner on public.aurora_modules (owner_id, updated_at desc);
alter table public.aurora_modules enable row level security;
drop policy if exists "forge owner read" on public.aurora_modules;
drop policy if exists "forge owner insert" on public.aurora_modules;
drop policy if exists "forge owner update" on public.aurora_modules;
drop policy if exists "forge owner delete" on public.aurora_modules;
create policy "forge owner read" on public.aurora_modules for select using (owner_id = auth.uid() and public.aurora_can_forge(auth.uid()));
create policy "forge owner insert" on public.aurora_modules for insert with check (owner_id = auth.uid() and public.aurora_can_forge(auth.uid()));
create policy "forge owner update" on public.aurora_modules for update using (owner_id = auth.uid() and public.aurora_can_forge(auth.uid())) with check (owner_id = auth.uid() and public.aurora_can_forge(auth.uid()));
create policy "forge owner delete" on public.aurora_modules for delete using (owner_id = auth.uid() and public.aurora_can_forge(auth.uid()));
