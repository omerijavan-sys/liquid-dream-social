-- Signed-in users could set profiles.adult_verified_at on themselves, which is all is_adult_verified() checks.
-- Like the email and phone flags, only the backend (service role) may change it now.
-- Same function as 20261204150000_firebase_verification.sql, with adult_verified_at added; the trigger already exists.
-- Note: verify_adult(date) runs as the signed-in user, so it can no longer grant the flag either.
create or replace function public.protect_verification_flags() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), 'service_role') <> 'service_role' then
    if tg_op = 'INSERT' then
      new.email_verified := false; new.phone_verified := false; new.phone_verified_at := null;
      new.adult_verified_at := null;
    else
      new.email_verified := old.email_verified; new.phone_verified := old.phone_verified; new.phone_verified_at := old.phone_verified_at;
      new.adult_verified_at := old.adult_verified_at;
    end if;
  end if;
  return new;
end $$;
revoke all on function public.protect_verification_flags() from public, anon, authenticated;
drop trigger if exists profiles_protect_verification on public.profiles;
create trigger profiles_protect_verification before insert or update on public.profiles
  for each row execute function public.protect_verification_flags();
