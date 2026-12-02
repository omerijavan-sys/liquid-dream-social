-- Prime Store: developers send in apps. Aurora AI: sign in with Primegram, and chats kept on the account.
-- Written to run on top of 20261130150000 and 20261130200000. Safe to run twice.

-- ───────────── Which apps a person can sign in to ─────────────
create or replace function public.connect_approve(p_app text, p_challenge text) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _code text;
begin
  if _uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to your Primegram account first';
  end if;
  if p_app is null or p_app not in ('prime-store', 'aurora-studio', 'aurora-ai') then raise exception 'Unknown app'; end if;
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

-- ───────────── Developers send in apps ─────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('store-submissions', 'store-submissions', false, 52428800,
        array['application/vnd.android.package-archive', 'application/octet-stream'])
on conflict (id) do update set public = false, file_size_limit = 52428800,
  allowed_mime_types = array['application/vnd.android.package-archive', 'application/octet-stream'];
-- No storage policy is added on purpose: nobody but the upload function (service role) can read or write this bucket.

create table if not exists public.store_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  app_name text not null check (char_length(app_name) between 2 and 40),
  summary text not null check (char_length(summary) between 10 and 100),
  about text not null check (char_length(about) between 40 and 1500),
  category text not null check (category in ('Games', 'Social', 'Photo and video', 'Productivity', 'Utilities', 'Music', 'Education', 'Personalisation', 'Sports', 'Other')),
  version text not null check (version ~ '^[0-9]{1,4}(\.[0-9]{1,4}){0,3}$'),
  package_name text check (package_name ~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' and char_length(package_name) <= 150),
  privacy_url text not null check (char_length(privacy_url) <= 200),
  data_note text not null check (char_length(data_note) between 10 and 500),
  file_path text not null,
  file_bytes bigint,
  claimed_sha256 text check (claimed_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected', 'withdrawn')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  agreed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists store_submissions_user_idx on public.store_submissions (user_id, created_at desc);
alter table public.store_submissions enable row level security;
revoke all on public.store_submissions from public, anon, authenticated;

create or replace function public.store_submission_card(_s public.store_submissions) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', _s.id, 'name', _s.app_name, 'summary', _s.summary, 'category', _s.category,
    'version', _s.version, 'status', _s.status, 'note', _s.review_note, 'bytes', _s.file_bytes,
    'created_at', _s.created_at, 'updated_at', _s.updated_at)
$$;

-- Step 1: the details and the file's size. Returns where the file goes; the upload function hands out the permission to send it.
create or replace function public.store_submission_start(
  p_token text, p_name text, p_summary text, p_about text, p_category text, p_version text,
  p_package text, p_privacy text, p_data text, p_bytes bigint, p_agree boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  _uid uuid := public.connect_user(p_token);
  _name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  _summary text := btrim(regexp_replace(coalesce(p_summary, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
  _about text := btrim(coalesce(p_about, ''));
  _version text := btrim(coalesce(p_version, ''));
  _package text := nullif(btrim(coalesce(p_package, '')), '');
  _privacy text := btrim(coalesce(p_privacy, ''));
  _data text := btrim(coalesce(p_data, ''));
  _id uuid := gen_random_uuid();
begin
  if _uid is null then raise exception 'Sign in with Primegram again'; end if;
  if not exists (select 1 from public.store_developers where user_id = _uid and status = 'approved') then
    raise exception 'Only approved developers can send in apps. Register first and wait for the approval.';
  end if;
  if p_agree is not true then raise exception 'Tick the box to confirm the app follows the developer rules'; end if;
  if char_length(_name) not between 2 and 40 then raise exception 'App name needs 2 to 40 characters'; end if;
  if char_length(_summary) not between 10 and 100 then raise exception 'The short description needs 10 to 100 characters'; end if;
  if char_length(_about) not between 40 and 1500 then raise exception 'Say what the app does in 40 to 1500 characters'; end if;
  if p_category is null or p_category not in ('Games', 'Social', 'Photo and video', 'Productivity', 'Utilities', 'Music', 'Education', 'Personalisation', 'Sports', 'Other') then
    raise exception 'Choose a category';
  end if;
  if _version !~ '^[0-9]{1,4}(\.[0-9]{1,4}){0,3}$' then raise exception 'The version looks like 1.0 or 2.3.1'; end if;
  if _package is not null and (_package !~ '^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$' or char_length(_package) > 150) then
    raise exception 'The package name looks like com.yourname.app';
  end if;
  if char_length(_privacy) > 200 or _privacy !~ '^https://[^[:space:]<>"''/]+\.[^[:space:]<>"'']+$' then
    raise exception 'The privacy policy address must start with https://';
  end if;
  if char_length(_data) not between 10 and 500 then raise exception 'Say what data the app collects, in 10 to 500 characters. Write "None" if it collects nothing.'; end if;
  if p_bytes is null or p_bytes < 10000 or p_bytes > 52428800 then raise exception 'The APK must be between 10 KB and 50 MB'; end if;

  perform pg_advisory_xact_lock(hashtextextended('submit:' || _uid::text, 0));
  delete from public.store_submissions where user_id = _uid and status = 'draft' and created_at < now() - interval '1 day';
  if (select count(*) from public.store_submissions where user_id = _uid and status in ('draft', 'pending')) >= 3 then
    raise exception 'You already have 3 apps waiting. Withdraw one or wait for Aurora''s answer.';
  end if;
  if (select count(*) from public.store_submissions where user_id = _uid and created_at > now() - interval '1 day') >= 8 then
    raise exception 'That is enough for today. Try again tomorrow.';
  end if;
  insert into public.store_submissions (id, user_id, app_name, summary, about, category, version, package_name, privacy_url, data_note, file_path)
    values (_id, _uid, _name, _summary, _about, p_category, _version, _package, _privacy, _data, _uid::text || '/' || _id::text || '.apk');
  return jsonb_build_object('id', _id);
end $$;

-- For the upload function only: the place a draft's file goes, or null.
create or replace function public.store_submission_path(p_token text, p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.connect_user(p_token); _path text;
begin
  if _uid is null then return null; end if;
  select file_path into _path from public.store_submissions
    where id = p_id and user_id = _uid and status = 'draft' and created_at > now() - interval '1 day';
  return _path;
end $$;

-- Step 2: the file arrived. Checks that it is really there, then sends the app to review.
create or replace function public.store_submission_finish(p_token text, p_id uuid, p_sha256 text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.connect_user(p_token); _s public.store_submissions; _size bigint;
begin
  if _uid is null then raise exception 'Sign in with Primegram again'; end if;
  select * into _s from public.store_submissions where id = p_id and user_id = _uid for update;
  if _s.id is null or _s.status <> 'draft' then raise exception 'This app was not found. Start again.'; end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'The file check did not finish. Try again.'; end if;
  select (o.metadata ->> 'size')::bigint into _size from storage.objects o
    where o.bucket_id = 'store-submissions' and o.name = _s.file_path;
  if _size is null then raise exception 'The file did not arrive. Try sending it again.'; end if;
  if _size < 10000 or _size > 52428800 then raise exception 'The APK must be between 10 KB and 50 MB'; end if;
  update public.store_submissions set status = 'pending', file_bytes = _size, claimed_sha256 = p_sha256, updated_at = now()
    where id = _s.id returning * into _s;
  return public.store_submission_card(_s);
end $$;

create or replace function public.store_submissions_mine(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare _uid uuid := public.connect_user(p_token);
begin
  if _uid is null then raise exception 'Sign in with Primegram again'; end if;
  return coalesce((select jsonb_agg(public.store_submission_card(s) order by s.created_at desc)
    from (select * from public.store_submissions where user_id = _uid and status <> 'draft' and status <> 'withdrawn'
          order by created_at desc limit 20) s), '[]'::jsonb);
end $$;

-- Takes an app back. Returns the file's place so the upload function can delete the file as well.
create or replace function public.store_submission_withdraw(p_token text, p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.connect_user(p_token); _path text;
begin
  if _uid is null then raise exception 'Sign in with Primegram again'; end if;
  update public.store_submissions set status = 'withdrawn', updated_at = now()
    where id = p_id and user_id = _uid and status in ('draft', 'pending', 'rejected')
    returning file_path into _path;
  if _path is null then raise exception 'That app can no longer be withdrawn.'; end if;
  return _path;
end $$;

-- Primegram admin: what was sent in, waiting ones first.
create or replace function public.store_submissions_admin() returns table (
  id uuid, user_id uuid, developer_name text, contact_email text, app_name text, summary text, about text, category text,
  version text, package_name text, privacy_url text, data_note text, file_bytes bigint, claimed_sha256 text,
  status text, review_note text, created_at timestamptz, updated_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  return query
    select s.id, s.user_id, d.developer_name, d.contact_email, s.app_name, s.summary, s.about, s.category, s.version,
           s.package_name, s.privacy_url, s.data_note, s.file_bytes, s.claimed_sha256, s.status, s.review_note, s.created_at, s.updated_at
    from public.store_submissions s left join public.store_developers d on d.user_id = s.user_id
    where s.status in ('pending', 'approved', 'rejected')
    order by (s.status = 'pending') desc, s.updated_at desc limit 200;
end $$;

-- The file's place, for an admin who is about to download and check it.
create or replace function public.store_submission_admin_path(p_id uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare _path text;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  select file_path into _path from public.store_submissions where id = p_id and status in ('pending', 'approved', 'rejected');
  return _path;
end $$;

create or replace function public.store_submission_review(p_id uuid, p_status text, p_note text, p_seen timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare _note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  if p_status is null or p_status not in ('approved', 'rejected') then raise exception 'Choose approve or reject'; end if;
  if char_length(_note) > 300 then raise exception 'Keep the note under 300 characters'; end if;
  update public.store_submissions set status = p_status, review_note = _note, reviewed_by = auth.uid(), reviewed_at = now(), updated_at = now()
    where id = p_id and updated_at = p_seen and status in ('pending', 'approved', 'rejected');
  if not found then raise exception 'This app changed. Refresh and read it again.'; end if;
  begin
    insert into public.security_audit_log (user_id, category, event, details)
      values (auth.uid(), 'admin', 'store_submission_' || p_status, jsonb_build_object('target', p_id));
  exception when others then null;
  end;
end $$;

-- ───────────── Aurora AI: history ─────────────
create table if not exists public.ai_chats (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 60),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_chats_user_idx on public.ai_chats (user_id, updated_at desc);
create table if not exists public.ai_messages (
  id bigint generated always as identity primary key,
  chat_id uuid not null references public.ai_chats(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(content) between 1 and 12000),
  had_photo boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ai_messages_chat_idx on public.ai_messages (chat_id, id);
alter table public.ai_chats enable row level security;
alter table public.ai_messages enable row level security;
revoke all on public.ai_chats, public.ai_messages from public, anon, authenticated;

create table if not exists public.ai_turns (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists ai_turns_user_idx on public.ai_turns (user_id, at);
alter table public.ai_turns enable row level security;
revoke all on public.ai_turns from public, anon, authenticated;

-- The person a Aurora AI key belongs to, or null. For the functions below only.
create or replace function public.ai_user(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  if p_token is null or length(p_token) > 100 then return null; end if;
  update public.connect_sessions set last_used_at = now()
    where token_hash = sha256(convert_to(p_token, 'UTF8')) and app = 'aurora-ai' and expires_at > now()
    returning user_id into _uid;
  if _uid is null or public.connect_banned(_uid) then return null; end if;
  return _uid;
end $$;

-- Takes one question for the holder of an Aurora AI key: 'ok', 'fast' (10 a minute), 'day' (200 a day),
-- or null when the key is not a working Aurora AI sign-in.
create or replace function public.ai_turn(p_token text) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.ai_user(p_token);
begin
  if _uid is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai:' || _uid::text, 0));
  delete from public.ai_turns where user_id = _uid and at < clock_timestamp() - interval '24 hours';
  if (select count(*) from public.ai_turns where user_id = _uid and at > clock_timestamp() - interval '1 minute') >= 10 then return 'fast'; end if;
  if (select count(*) from public.ai_turns where user_id = _uid) >= 200 then return 'day'; end if;
  insert into public.ai_turns (user_id, at) values (_uid, clock_timestamp());
  return 'ok';
end $$;

-- Keeps one question and its answer. A new chat id starts a chat; the oldest chats go after 100, the oldest messages after 400 in a chat.
-- Returns the chat's title, or null when the key is not working.
create or replace function public.ai_chat_append(p_token text, p_chat uuid, p_user text, p_assistant text, p_photo boolean) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.ai_user(p_token); _title text; _owner uuid;
begin
  if _uid is null or p_chat is null then return null; end if;
  if char_length(btrim(coalesce(p_user, ''))) = 0 or char_length(btrim(coalesce(p_assistant, ''))) = 0 then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai-chat:' || _uid::text, 0));
  select user_id, title into _owner, _title from public.ai_chats where id = p_chat;
  if _owner is not null and _owner <> _uid then return null; end if;
  if _owner is null then
    _title := left(btrim(regexp_replace(p_user, '[[:space:][:cntrl:]]+', ' ', 'g')), 60);
    if _title = '' then _title := 'New chat'; end if;
    insert into public.ai_chats (id, user_id, title) values (p_chat, _uid, _title);
    delete from public.ai_chats where id in (select id from public.ai_chats where user_id = _uid order by updated_at desc offset 100);
  end if;
  insert into public.ai_messages (chat_id, role, content, had_photo) values
    (p_chat, 'user', left(p_user, 12000), coalesce(p_photo, false)),
    (p_chat, 'assistant', left(p_assistant, 12000), false);
  delete from public.ai_messages where chat_id = p_chat and id in (select id from public.ai_messages where chat_id = p_chat order by id desc offset 400);
  update public.ai_chats set updated_at = now() where id = p_chat;
  return _title;
end $$;

create or replace function public.ai_chats_list(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare _uid uuid := public.ai_user(p_token);
begin
  if _uid is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'title', c.title, 'updated_at', c.updated_at) order by c.updated_at desc)
    from (select * from public.ai_chats where user_id = _uid order by updated_at desc limit 100) c), '[]'::jsonb);
end $$;

create or replace function public.ai_chat_load(p_token text, p_chat uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare _uid uuid := public.ai_user(p_token);
begin
  if _uid is null then return null; end if;
  if not exists (select 1 from public.ai_chats where id = p_chat and user_id = _uid) then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('role', m.role, 'content', m.content, 'photo', m.had_photo) order by m.id)
    from public.ai_messages m where m.chat_id = p_chat), '[]'::jsonb);
end $$;

create or replace function public.ai_chat_delete(p_token text, p_chat uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.ai_user(p_token);
begin
  if _uid is null then return null; end if;
  delete from public.ai_chats where id = p_chat and user_id = _uid;
  return found;
end $$;

create or replace function public.ai_history_clear(p_token text) returns boolean
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.ai_user(p_token);
begin
  if _uid is null then return null; end if;
  delete from public.ai_chats where user_id = _uid;
  return true;
end $$;

create or replace function public.ai_me(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare _uid uuid := public.ai_user(p_token);
begin
  if _uid is null then return null; end if;
  return public.connect_card(_uid) - 'developer';
end $$;

create or replace function public.ai_sign_out(p_token text) returns void
language sql security definer set search_path = public as $$
  delete from public.connect_sessions where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8')) and app = 'aurora-ai'
$$;

-- ───────────── Who may call what ─────────────
revoke all on function
  public.store_submission_card(public.store_submissions),
  public.store_submission_start(text, text, text, text, text, text, text, text, text, bigint, boolean),
  public.store_submission_path(text, uuid), public.store_submission_finish(text, uuid, text),
  public.store_submissions_mine(text), public.store_submission_withdraw(text, uuid),
  public.store_submissions_admin(), public.store_submission_admin_path(uuid),
  public.store_submission_review(uuid, text, text, timestamptz),
  public.ai_user(text), public.ai_turn(text), public.ai_chat_append(text, uuid, text, text, boolean),
  public.ai_chats_list(text), public.ai_chat_load(text, uuid), public.ai_chat_delete(text, uuid),
  public.ai_history_clear(text), public.ai_me(text), public.ai_sign_out(text)
from public, anon, authenticated;
grant execute on function
  public.store_submissions_admin(), public.store_submission_admin_path(uuid),
  public.store_submission_review(uuid, text, text, timestamptz)
to authenticated;
-- the store and Aurora AI have no Primegram session: they send the key from connect_exchange, or nothing
grant execute on function
  public.store_submission_start(text, text, text, text, text, text, text, text, text, bigint, boolean),
  public.store_submission_path(text, uuid), public.store_submission_finish(text, uuid, text),
  public.store_submissions_mine(text), public.store_submission_withdraw(text, uuid),
  public.ai_turn(text), public.ai_chat_append(text, uuid, text, text, boolean),
  public.ai_chats_list(text), public.ai_chat_load(text, uuid), public.ai_chat_delete(text, uuid),
  public.ai_history_clear(text), public.ai_me(text), public.ai_sign_out(text)
to anon, authenticated;
