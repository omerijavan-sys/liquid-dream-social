-- Free phone verification: the user sends a code to Primegram's WhatsApp number, so no paid OTP message is ever sent.
create table if not exists public.wa_verifications (
  id uuid primary key default gen_random_uuid(),
  phone text not null,                 -- digits only, e.g. 2547XXXXXXXX
  code text not null,
  nonce_hash text not null,            -- sha256 of a secret only the signing-up device knows
  status text not null default 'pending' check (status in ('pending','verified','used')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes',
  verified_at timestamptz
);
alter table public.wa_verifications enable row level security; -- no policies: only the backend functions (service role) can touch it
create unique index if not exists wa_verifications_pending_code on public.wa_verifications (code) where status = 'pending';
create index if not exists wa_verifications_phone_created on public.wa_verifications (phone, created_at desc);
revoke all on public.wa_verifications from anon, authenticated;

-- Does an account with this phone number already exist? (service role only)
create or replace function public.wa_phone_taken(_phone text) returns boolean
language sql security definer set search_path = public, auth stable as
$$ select exists (select 1 from auth.users where regexp_replace(coalesce(phone,''), '\D', '', 'g') = regexp_replace(_phone, '\D', '', 'g')) $$;
revoke all on function public.wa_phone_taken(text) from public, anon, authenticated;
grant execute on function public.wa_phone_taken(text) to service_role;
