-- Email + phone verification (Firebase Auth proves it; Supabase stores the result).
-- profiles is publicly readable, so it only carries yes/no flags. The phone number itself lives in a private table.
alter table public.profiles
  add column if not exists email_verified boolean not null default false,
  add column if not exists phone_verified boolean not null default false,
  add column if not exists phone_verified_at timestamptz;

-- Nobody can grant themselves these flags from the browser; only the backend (service role) may change them.
create or replace function public.protect_verification_flags() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), 'service_role') <> 'service_role' then
    if tg_op = 'INSERT' then
      new.email_verified := false; new.phone_verified := false; new.phone_verified_at := null;
    else
      new.email_verified := old.email_verified; new.phone_verified := old.phone_verified; new.phone_verified_at := old.phone_verified_at;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.protect_verification_flags() from public, anon, authenticated;
drop trigger if exists profiles_protect_verification on public.profiles;
create trigger profiles_protect_verification before insert or update on public.profiles
  for each row execute function public.protect_verification_flags();

-- Private: one row per user. Only the owner can read their own row; nobody can write from the browser.
create table if not exists public.user_verifications (
  user_id uuid primary key references auth.users(id) on delete cascade,
  firebase_uid text,
  email text,
  email_verified_at timestamptz,
  phone_e164 text,
  phone_verified_at timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.user_verifications enable row level security;
drop policy if exists "Users read their own verification" on public.user_verifications;
create policy "Users read their own verification" on public.user_verifications for select using (auth.uid() = user_id);
revoke insert, update, delete on public.user_verifications from anon, authenticated;
-- one verified phone number per account
create unique index if not exists user_verifications_phone_unique on public.user_verifications (phone_e164) where phone_e164 is not null;
