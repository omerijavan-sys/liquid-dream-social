-- Sign in with Primegram for Aurora Studio, and the allowance for asking Aurora to edit a video.

-- Studio joins Prime Store as an app a person can sign in to. Everything else about connect_approve is unchanged.
create or replace function public.connect_approve(p_app text, p_challenge text) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _code text;
begin
  if _uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to your Primegram account first';
  end if;
  if p_app is null or p_app not in ('prime-store', 'aurora-studio') then raise exception 'Unknown app'; end if;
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

-- Only Prime Store learns about a developer registration. Other apps get the profile card alone.
create or replace function public.connect_exchange(p_app text, p_code text, p_verifier text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare _row public.connect_codes; _token text; _until timestamptz := now() + interval '30 days'; _card jsonb;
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
  _card := public.connect_card(_row.user_id);
  if p_app <> 'prime-store' then _card := _card - 'developer'; end if;
  return _card || jsonb_build_object('token', _token, 'expires_at', _until);
end $$;

-- One row for each time someone asks Aurora to edit. Rows older than a day are thrown away.
create table if not exists public.studio_ai_turns (
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists studio_ai_turns_user_idx on public.studio_ai_turns (user_id, at);
alter table public.studio_ai_turns enable row level security;
revoke all on public.studio_ai_turns from public, anon, authenticated;

-- Takes one turn for the holder of a Studio key: 'ok', 'fast' (6 a minute), 'day' (60 a day),
-- or null when the key is not a working Studio sign-in. The key only ever spends its owner's own turns.
create or replace function public.studio_ai_turn(p_token text) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  if p_token is null or length(p_token) > 100 then return null; end if;
  update public.connect_sessions set last_used_at = now()
    where token_hash = sha256(convert_to(p_token, 'UTF8')) and app = 'aurora-studio' and expires_at > now()
    returning user_id into _uid;
  if _uid is null or public.connect_banned(_uid) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('studio-ai:' || _uid::text, 0));
  delete from public.studio_ai_turns where user_id = _uid and at < clock_timestamp() - interval '24 hours';
  if (select count(*) from public.studio_ai_turns where user_id = _uid and at > clock_timestamp() - interval '1 minute') >= 6 then
    return 'fast';
  end if;
  if (select count(*) from public.studio_ai_turns where user_id = _uid) >= 60 then return 'day'; end if;
  insert into public.studio_ai_turns (user_id, at) values (_uid, clock_timestamp());
  return 'ok';
end $$;

revoke all on function public.studio_ai_turn(text) from public, anon, authenticated;
-- the function that talks to Aurora has no Primegram session: it passes on the key Studio sent
grant execute on function public.studio_ai_turn(text) to anon, authenticated;
