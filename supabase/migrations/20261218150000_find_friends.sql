-- Find friends from your contacts, opt-in on both sides.
--
-- * "Let friends find me" is off until a person turns it on. Only adults with a verified phone or email can.
-- * We never store a phone number or email for matching, only a salted hash of the verified one. The phone or email
--   book on the device is hashed on the device before it is sent, and what the server compares is hashed again with a
--   secret only the database knows, so a copy of the table can't be turned back into numbers.
-- * To search you must be findable yourself, you can search 5 times a day (500 contacts each), only people who also
--   opted in can match, and blocked, banned and teen accounts never appear.
-- * Nothing from a search is kept.

insert into public.app_private (key, value)
values ('contact_pepper', replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (key) do nothing;

create table if not exists public.contact_discoverable (
  user_id uuid primary key references auth.users(id) on delete cascade,
  phone_hash text,
  email_hash text,
  created_at timestamptz not null default now()
);
create index if not exists contact_discoverable_phone on public.contact_discoverable (phone_hash) where phone_hash is not null;
create index if not exists contact_discoverable_email on public.contact_discoverable (email_hash) where email_hash is not null;
alter table public.contact_discoverable enable row level security;
revoke all on public.contact_discoverable from anon, authenticated;
-- No policies: only the functions below touch it.

-- The device sends sha256 of "+2547…" or of the lowercase email. The server adds its secret and hashes again.
create or replace function public._contact_hash(_client_hash text) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to((select value from public.app_private where key = 'contact_pepper') || ':' || lower(_client_hash), 'UTF8')), 'hex')
$$;
revoke all on function public._contact_hash(text) from public, anon, authenticated;

create or replace function public._is_adult(_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_birthdates d where d.user_id = _uid and d.date_of_birth <= current_date - interval '18 years')
$$;
revoke all on function public._is_adult(uuid) from public, anon, authenticated;

create or replace function public.contact_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); v record;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  select phone_e164, phone_verified_at, email, email_verified_at into v from public.user_verifications where user_id = me;
  return jsonb_build_object('adult', public._is_adult(me),
    'phone', coalesce(v.phone_e164 is not null and v.phone_verified_at is not null, false),
    'email', coalesce(v.email is not null and v.email_verified_at is not null, false),
    'on', exists (select 1 from public.contact_discoverable where user_id = me));
end $$;
revoke all on function public.contact_status() from public, anon;
grant execute on function public.contact_status() to authenticated;

create or replace function public.set_discoverable(_on boolean) returns boolean
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); v record; ph text; em text;
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not coalesce(_on, false) then
    delete from public.contact_discoverable where user_id = me;
    return false;
  end if;
  if not public._is_adult(me) then raise exception 'Finding friends from contacts is only for adults' using errcode = '42501'; end if;
  select phone_e164, phone_verified_at, email, email_verified_at into v from public.user_verifications where user_id = me;
  if v.phone_e164 is not null and v.phone_verified_at is not null then
    ph := public._contact_hash(encode(sha256(convert_to(v.phone_e164, 'UTF8')), 'hex'));
  end if;
  if v.email is not null and v.email_verified_at is not null then
    em := public._contact_hash(encode(sha256(convert_to(lower(btrim(v.email)), 'UTF8')), 'hex'));
  end if;
  if ph is null and em is null then raise exception 'Verify your phone number or email first' using errcode = '22023'; end if;
  insert into public.contact_discoverable (user_id, phone_hash, email_hash) values (me, ph, em)
  on conflict (user_id) do update set phone_hash = excluded.phone_hash, email_hash = excluded.email_hash;
  return true;
end $$;
revoke all on function public.set_discoverable(boolean) from public, anon;
grant execute on function public.set_discoverable(boolean) to authenticated;

-- A changed or removed phone or email can't stay findable under the old one: the person turns it on again.
create or replace function public._contact_reset() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.contact_discoverable where user_id = new.user_id;
  return new;
end $$;
revoke all on function public._contact_reset() from public, anon, authenticated;
drop trigger if exists contact_reset on public.user_verifications;
create trigger contact_reset after update of phone_e164, email on public.user_verifications
  for each row when (old.phone_e164 is distinct from new.phone_e164 or old.email is distinct from new.email) execute function public._contact_reset();

create or replace function public.find_contacts(_hashes text[])
returns table (user_id uuid, username text, display_name text, avatar_url text, is_verified boolean)
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); hs text[];
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  if not exists (select 1 from public.contact_discoverable c where c.user_id = me) then
    raise exception 'Turn on "Let friends find me" first' using errcode = '42501';
  end if;
  if _hashes is null or cardinality(_hashes) > 500 then raise exception 'Send up to 500 contacts at a time' using errcode = '22023'; end if;
  perform public._rate_gate('contacts', 5, 86400);
  select coalesce(array_agg(distinct public._contact_hash(h)), '{}') into hs from unnest(_hashes) h where h ~ '^[0-9a-fA-F]{64}$';
  return query
    select p.user_id, p.username, p.display_name, p.avatar_url, coalesce(p.is_verified, false)
      from public.contact_discoverable c
      join public.profiles p on p.user_id = c.user_id
     where c.user_id <> me
       and (c.phone_hash = any (hs) or c.email_hash = any (hs))
       and public._is_adult(c.user_id)
       and not exists (select 1 from public.user_blocks b where (b.blocker_id = me and b.blocked_id = c.user_id) or (b.blocker_id = c.user_id and b.blocked_id = me))
       and not exists (select 1 from public.user_bans x where x.user_id = c.user_id and (x.expires_at is null or x.expires_at > now()))
     order by p.username
     limit 200;
end $$;
revoke all on function public.find_contacts(text[]) from public, anon;
grant execute on function public.find_contacts(text[]) to authenticated;
