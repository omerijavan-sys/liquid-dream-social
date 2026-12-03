-- Aurora Chat can sign in with Primegram. The one-time code is traded for a real Primegram session by the
-- chat-connect-session function (service role only), so chat keeps its row-level security.
create or replace function public.connect_approve(p_app text, p_challenge text) returns text
language plpgsql security definer set search_path = public as $$
declare _uid uuid := auth.uid(); _code text;
begin
  if _uid is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Sign in to your Primegram account first';
  end if;
  if p_app is null or p_app not in ('prime-store', 'aurora-studio', 'aurora-ai', 'aurora-chat') then raise exception 'Unknown app'; end if;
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

-- Spends a one-time code for the person's id. Only the chat-connect-session function (service role) may call it.
create or replace function public.connect_redeem(p_app text, p_code text, p_verifier text) returns uuid
language plpgsql security definer set search_path = public as $$
declare _row public.connect_codes;
begin
  if p_app is distinct from 'aurora-chat' then return null; end if;
  if p_code is null or length(p_code) > 100 or p_verifier is null or p_verifier !~ '^[A-Za-z0-9._~-]{43,128}$' then return null; end if;
  delete from public.connect_codes where code_hash = sha256(convert_to(p_code, 'UTF8')) returning * into _row;
  if _row.user_id is null or _row.app is distinct from p_app or _row.expires_at <= now()
     or _row.challenge is distinct from public.connect_b64(sha256(convert_to(p_verifier, 'UTF8')))
     or public.connect_banned(_row.user_id) then
    return null;
  end if;
  return _row.user_id;
end $$;
revoke execute on function public.connect_redeem(text, text, text) from public, anon, authenticated;
grant execute on function public.connect_redeem(text, text, text) to service_role;
