-- Aurora AI daily allowance grows with Premium, so the AI bill grows with revenue.
-- Free: 40 questions a day. Any Premium tier: 300. Admins and moderators: 5000.
create or replace function public.ai_daily_cap(_uid uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select case
    when public.has_role(_uid, 'admin') or public.has_role(_uid, 'moderator') then 5000
    when coalesce(public.premium_level_of(_uid), 0) >= 1 then 300
    else 40 end
$$;
revoke all on function public.ai_daily_cap(uuid) from public, anon;

-- One counter for all Aurora chat: the Aurora AI app (token) and the in-app assistant (signed-in user).
create or replace function public.ai_turn_for(_uid uuid)
returns text language plpgsql security definer set search_path to 'public' as $$
begin
  if _uid is null then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('ai:' || _uid::text, 0));
  delete from public.ai_turns where user_id = _uid and at < clock_timestamp() - interval '24 hours';
  if (select count(*) from public.ai_turns where user_id = _uid and at > clock_timestamp() - interval '1 minute') >= 10 then return 'fast'; end if;
  if (select count(*) from public.ai_turns where user_id = _uid) >= public.ai_daily_cap(_uid) then return 'day'; end if;
  insert into public.ai_turns (user_id, at) values (_uid, clock_timestamp());
  return 'ok';
end $$;
revoke all on function public.ai_turn_for(uuid) from public, anon, authenticated;

create or replace function public.ai_turn(p_token text)
returns text language plpgsql security definer set search_path to 'public' as $$
begin
  return public.ai_turn_for(public.ai_user(p_token));
end $$;

-- In-app assistant: counts a turn for whoever is signed in.
create or replace function public.app_ai_turn()
returns text language plpgsql security definer set search_path to 'public' as $$
begin
  return public.ai_turn_for(auth.uid());
end $$;
revoke all on function public.app_ai_turn() from public, anon;
grant execute on function public.app_ai_turn() to authenticated;
