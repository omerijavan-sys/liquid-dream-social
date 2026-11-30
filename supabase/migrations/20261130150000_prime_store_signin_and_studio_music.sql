-- Sign in with Primegram for Prime Store, developer registration, and songs people let Aurora Studio use.

-- ───────────── Sign in with Primegram ─────────────
-- The other app never sees the password or the Primegram session. The person approves on primegramx.co.ke, the app
-- gets a one-time code and trades it, with a secret only it knows, for a key that opens nothing but the profile card
-- and the developer form below. Only hashes of codes and keys are stored.

create table if not exists public.connect_codes (
  code_hash bytea primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  app text not null,
  challenge text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists connect_codes_user_idx on public.connect_codes (user_id, created_at);

create table if not exists public.connect_sessions (
  token_hash bytea primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  app text not null,
  created_at timestamptz not null default now(),
  last_used_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists connect_sessions_user_idx on public.connect_sessions (user_id, app);

-- no policies: only the functions below can read or write these
alter table public.connect_codes enable row level security;
alter table public.connect_sessions enable row level security;
revoke all on public.connect_codes, public.connect_sessions from public, anon, authenticated;

create or replace function public.connect_b64(_bytes bytea) returns text
language sql immutable set search_path = public as $$
  select translate(encode(_bytes, 'base64'), E'+/=\n', '-_')
$$;

create or replace function public.connect_banned(_uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_bans where user_id = _uid and (expires_at is null or expires_at > now()))
$$;

-- Called on primegramx.co.ke by the signed-in person when they press Allow.
create or replace function public.connect_approve(p_app text, p_challenge text) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _code text;
begin
  if _uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to your Primegram account first';
  end if;
  if p_app is distinct from 'prime-store' then raise exception 'Unknown app'; end if;
  if p_challenge is null or p_challenge !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'This sign-in link is not complete. Start again from the app.'; end if;
  if public.connect_banned(_uid) then raise exception 'This account is suspended'; end if;
  if not exists (select 1 from public.profiles where user_id = _uid) then raise exception 'Finish setting up your profile first'; end if;
  perform pg_advisory_xact_lock(hashtextextended('connect:' || _uid::text, 0));
  delete from public.connect_codes where created_at < now() - interval '10 minutes';
  if (select count(*) from public.connect_codes where user_id = _uid) >= 10 then
    raise exception 'Too many tries. Wait a few minutes.';
  end if;
  _code := public.connect_b64(extensions.gen_random_bytes(32));
  insert into public.connect_codes (code_hash, user_id, app, challenge, expires_at)
    values (sha256(convert_to(_code, 'UTF8')), _uid, p_app, p_challenge, now() + interval '2 minutes');
  return _code;
end $$;

-- Developer registrations (saved and reviewed by the functions further down).
create table if not exists public.store_developers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  developer_name text not null check (char_length(developer_name) between 2 and 40),
  contact_email text not null check (char_length(contact_email) <= 120),
  website text check (char_length(website) <= 200),
  about text not null check (char_length(about) between 20 and 600),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  agreed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid,
  reviewed_at timestamptz
);
create unique index if not exists store_developers_name_idx
  on public.store_developers (lower(developer_name)) where status <> 'rejected';
alter table public.store_developers enable row level security;
revoke all on public.store_developers from public, anon, authenticated;

-- What a connected app may know about the person. Nothing private (no email, phone or messages).
create or replace function public.connect_card(_uid uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'profile', (select jsonb_build_object('username', p.username, 'display_name', p.display_name,
                  'avatar_url', p.avatar_url, 'is_verified', coalesce(p.is_verified, false))
                from public.profiles p where p.user_id = _uid),
    'developer', (select jsonb_build_object('name', d.developer_name, 'email', d.contact_email, 'website', d.website,
                  'about', d.about, 'status', d.status, 'note', d.review_note)
                from public.store_developers d where d.user_id = _uid))
$$;

-- Trades the one-time code for a key. Returns null when the code is wrong, used or old (the code is gone either way).
create or replace function public.connect_exchange(p_app text, p_code text, p_verifier text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare _row public.connect_codes; _token text; _until timestamptz := now() + interval '30 days';
begin
  if p_code is null or length(p_code) > 100 or p_verifier is null or p_verifier !~ '^[A-Za-z0-9._~-]{43,128}$' then return null; end if;
  delete from public.connect_codes where code_hash = sha256(convert_to(p_code, 'UTF8')) returning * into _row;
  if _row.user_id is null or _row.app is distinct from p_app or _row.expires_at <= now()
     or _row.challenge is distinct from public.connect_b64(sha256(convert_to(p_verifier, 'UTF8')))
     or public.connect_banned(_row.user_id) then
    return null;
  end if;
  delete from public.connect_sessions where expires_at <= now();
  -- keep the nine newest, so a person can be signed in on ten devices
  delete from public.connect_sessions where token_hash in (
    select token_hash from public.connect_sessions where user_id = _row.user_id and app = p_app
    order by last_used_at desc offset 9);
  _token := public.connect_b64(extensions.gen_random_bytes(32));
  insert into public.connect_sessions (token_hash, user_id, app, expires_at)
    values (sha256(convert_to(_token, 'UTF8')), _row.user_id, p_app, _until);
  return public.connect_card(_row.user_id) || jsonb_build_object('token', _token, 'expires_at', _until);
end $$;

-- The person a Prime Store key belongs to, or null. For the functions below only.
create or replace function public.connect_user(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  if p_token is null or length(p_token) > 100 then return null; end if;
  update public.connect_sessions set last_used_at = now()
    where token_hash = sha256(convert_to(p_token, 'UTF8')) and app = 'prime-store' and expires_at > now()
    returning user_id into _uid;
  if _uid is not null and public.connect_banned(_uid) then return null; end if;
  return _uid;
end $$;

create or replace function public.connect_me(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.connect_user(p_token);
begin
  if _uid is null then return null; end if;
  return public.connect_card(_uid);
end $$;

create or replace function public.connect_sign_out(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from public.connect_sessions where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8'))
$$;

-- On Primegram: which apps are signed in with my account, and disconnect them.
create or replace function public.connect_my_apps() returns table (app text, devices integer, last_used_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.app, count(*)::int, max(s.last_used_at) from public.connect_sessions s
  where s.user_id = auth.uid() and s.expires_at > now() group by s.app
$$;

create or replace function public.connect_disconnect(p_app text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in to your Primegram account first'; end if;
  delete from public.connect_sessions where user_id = auth.uid() and app = p_app;
  delete from public.connect_codes where user_id = auth.uid() and app = p_app;
end $$;

-- ───────────── Developer registration: saving and review ─────────────
-- Register, or change a registration. A new name or website, or fixing a rejected one, goes back to review.
create or replace function public.store_developer_save(p_token text, p_name text, p_email text, p_website text, p_about text, p_agree boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := public.connect_user(p_token);
  _name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  _email text := btrim(coalesce(p_email, ''));
  _site text := nullif(btrim(coalesce(p_website, '')), '');
  _about text := btrim(coalesce(p_about, ''));
  _old public.store_developers;
begin
  if _uid is null then raise exception 'Sign in with Primegram again'; end if;
  if p_agree is not true then raise exception 'Tick the box to agree to the developer rules'; end if;
  if char_length(_name) not between 2 and 40 then raise exception 'Developer name needs 2 to 40 characters'; end if;
  if char_length(_email) > 120 or _email !~ '^[^[:space:]@<>]+@[^[:space:]@<>]+\.[^[:space:]@<>]+$' then raise exception 'Enter a working email address'; end if;
  if _site is not null and (char_length(_site) > 200 or _site !~ '^https://[^[:space:]<>"''/]+\.[^[:space:]<>"'']+$') then
    raise exception 'The website must start with https://';
  end if;
  if char_length(_about) not between 20 and 600 then raise exception 'Say what you build in 20 to 600 characters'; end if;
  select * into _old from public.store_developers where user_id = _uid for update;
  begin
    if _old.user_id is null then
      insert into public.store_developers (user_id, developer_name, contact_email, website, about)
        values (_uid, _name, _email, _site, _about);
    else
      update public.store_developers set
        developer_name = _name, contact_email = _email, website = _site, about = _about,
        agreed_at = now(), updated_at = now(),
        status = case when status = 'rejected' or developer_name is distinct from _name or website is distinct from _site
                      then 'pending' else status end,
        review_note = case when status = 'rejected' or developer_name is distinct from _name or website is distinct from _site
                           then null else review_note end
      where user_id = _uid;
    end if;
  exception when unique_violation then
    raise exception 'That developer name is taken';
  end;
  return public.connect_card(_uid);
end $$;

create or replace function public.store_developer_remove(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.connect_user(p_token);
begin
  if _uid is null then raise exception 'Sign in with Primegram again'; end if;
  delete from public.store_developers where user_id = _uid;
  return public.connect_card(_uid);
end $$;

-- Primegram admin: the people who registered, waiting ones first.
create or replace function public.store_developers_admin() returns table (
  user_id uuid, developer_name text, contact_email text, website text, about text, status text, review_note text,
  created_at timestamptz, updated_at timestamptz, username text, display_name text, avatar_url text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  return query
    select d.user_id, d.developer_name, d.contact_email, d.website, d.about, d.status, d.review_note,
           d.created_at, d.updated_at, p.username, p.display_name, p.avatar_url
    from public.store_developers d left join public.profiles p on p.user_id = d.user_id
    order by (d.status = 'pending') desc, d.updated_at desc limit 200;
end $$;

-- p_seen is the "updated_at" the admin was looking at, so a registration edited in the meantime is not approved unseen.
create or replace function public.store_developer_review(p_user uuid, p_status text, p_note text, p_seen timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  if p_status is null or p_status not in ('approved', 'rejected') then raise exception 'Choose approve or reject'; end if;
  if char_length(_note) > 300 then raise exception 'Keep the note under 300 characters'; end if;
  begin
    update public.store_developers set status = p_status, review_note = _note, reviewed_by = auth.uid(), reviewed_at = now()
      where user_id = p_user and updated_at = p_seen;
  exception when unique_violation then
    raise exception 'Another developer already uses that name';
  end;
  if not found then raise exception 'This registration changed. Refresh and read it again.'; end if;
  begin
    insert into public.security_audit_log (user_id, category, event, details)
      values (auth.uid(), 'admin', 'store_developer_' || p_status, jsonb_build_object('target', p_user));
  exception when others then null; -- never block the decision because of the audit row
  end;
end $$;

-- ───────────── Songs in Aurora Studio ─────────────
-- Off unless the person who uploaded the song turns it on.
alter table public.music_tracks add column if not exists allow_studio boolean not null default false;

create or replace function public.music_allow_studio(_id uuid, _allow boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or _allow is null then raise exception 'Sign in to your Primegram account first'; end if;
  -- the uploader decides; an admin may only switch it off
  update public.music_tracks set allow_studio = _allow
    where id = _id and (user_id = auth.uid() or (not _allow and public.has_role(auth.uid(), 'admin')));
  if not found then raise exception 'You can only change your own songs'; end if;
  return _allow;
end $$;

-- What Aurora Studio shows: allowed songs, from Primegram's own storage, by accounts in good standing.
create or replace function public.studio_tracks(p_search text default null, p_offset integer default 0)
returns table (id uuid, title text, artist text, audio_url text, duration integer, plays integer, uploader text)
language sql stable security definer set search_path = public as $$
  with q as (
    select '%' || replace(replace(replace(left(btrim(coalesce(p_search, '')), 60), '\', '\\'), '%', '\%'), '_', '\_') || '%' as like_text
  )
  select t.id, t.title, t.artist, t.audio_url, t.duration, t.plays, p.username
  from public.music_tracks t cross join q left join public.profiles p on p.user_id = t.user_id
  where t.allow_studio
    and t.audio_url ~ '^https://(pub-37993350e1d74ff0a8ffbf394fc68e1b\.r2\.dev|nrtvvddlnreqskzqksss\.supabase\.co/storage/v1/object/public)/'
    and not public.connect_banned(t.user_id)
    and (t.title ilike q.like_text or coalesce(t.artist, '') ilike q.like_text or coalesce(p.username, '') ilike q.like_text)
  order by t.created_at desc, t.id
  limit 30 offset least(greatest(coalesce(p_offset, 0), 0), 3000)
$$;

-- ───────────── Who may call what ─────────────
revoke all on function
  public.connect_b64(bytea), public.connect_banned(uuid), public.connect_card(uuid), public.connect_user(text),
  public.connect_approve(text, text), public.connect_exchange(text, text, text), public.connect_me(text),
  public.connect_sign_out(text), public.connect_my_apps(), public.connect_disconnect(text),
  public.store_developer_save(text, text, text, text, text, boolean), public.store_developer_remove(text),
  public.store_developers_admin(), public.store_developer_review(uuid, text, text, timestamptz),
  public.music_allow_studio(uuid, boolean), public.studio_tracks(text, integer)
from public, anon, authenticated;
grant execute on function
  public.connect_approve(text, text), public.connect_my_apps(), public.connect_disconnect(text),
  public.store_developers_admin(), public.store_developer_review(uuid, text, text, timestamptz),
  public.music_allow_studio(uuid, boolean)
to authenticated;
-- the store and the Studio app have no Primegram session: they send the key from connect_exchange, or nothing
grant execute on function
  public.connect_exchange(text, text, text), public.connect_me(text), public.connect_sign_out(text),
  public.store_developer_save(text, text, text, text, text, boolean), public.store_developer_remove(text),
  public.studio_tracks(text, integer)
to anon, authenticated;
