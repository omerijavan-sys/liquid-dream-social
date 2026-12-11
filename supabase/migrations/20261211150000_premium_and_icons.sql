-- Primegram Premium (blue tick) and App icons, sold from the wallet.
--   premium: 500 KES for 30 days. Blue tick on your profile and posts, custom app icons, DM Garage sellers.
--   icons:   100 KES for 30 days. Custom app icons only.
-- Gold, Founder Black, All Access and Official badges are no longer sold: only admins grant them.
-- Admins can also give anyone the blue tick (profiles.is_verified) or Premium (profiles.premium_until).

alter table public.profiles add column if not exists premium_until timestamptz;
alter table public.profiles add column if not exists icons_until timestamptz;

-- Only admins, or prime_subscribe itself, may change badges and paid perks.
create or replace function public.protect_profile_badges()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    new.is_official := old.is_official;
    new.is_verified := old.is_verified;
    new.badge := old.badge;
    new.founding_creator_until := old.founding_creator_until;
    if coalesce(current_setting('primegram.subscription_sync', true), '') <> 'on' then
      new.premium_until := old.premium_until;
      new.icons_until := old.icons_until;
    end if;
  end if;
  return new;
end $$;

create or replace function public.prime_subscribe(_tier text)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare _user_id uuid := auth.uid(); _price numeric; _expires_at timestamptz; _admin boolean; _kind text; _from timestamptz;
begin
  if _user_id is null then raise exception 'Authentication required'; end if;
  _admin := public.has_role(_user_id, 'admin');
  _kind := case _tier when 'blue' then 'premium' else _tier end; -- older apps still send "blue"
  case _kind
    when 'premium' then _price := 500;
    when 'icons' then _price := 100;
    when 'gold', 'black', 'all_access' then
      raise exception 'This badge is given by Primegram admins and cannot be bought';
    else raise exception 'Unknown subscription';
  end case;
  if not _admin then
    perform public.wallet_require_pin();
    perform pg_advisory_xact_lock(hashtextextended(_user_id::text, 0));
    if public.wallet_balance(_user_id) < _price then raise exception 'Insufficient balance — top up your wallet'; end if;
    insert into public.wallet_transactions (user_id, type, amount, counterparty, note)
      values (_user_id, 'send', _price, 'Primegram', case _kind when 'premium' then 'Primegram Premium' else 'App icons' end);
  end if;
  -- Paying again before it ends adds 30 days to what is left.
  select greatest(now(), coalesce(case _kind when 'premium' then premium_until else icons_until end, now()))
    into _from from public.profiles where user_id = _user_id;
  _expires_at := case when _admin then now() + interval '100 years' else coalesce(_from, now()) + interval '30 days' end;
  insert into public.prime_subscriptions (user_id, tier, price, expires_at) values (_user_id, _kind, _price, _expires_at);
  perform set_config('primegram.subscription_sync', 'on', true);
  if _kind = 'premium' then
    update public.profiles set premium_until = _expires_at where user_id = _user_id;
  else
    update public.profiles set icons_until = _expires_at where user_id = _user_id;
  end if;
  perform set_config('primegram.subscription_sync', 'off', true);
  return _expires_at;
end $$;

-- Your best active plan: a paid subscription, Premium an admin gave you, or a badge an admin granted.
create or replace function public.prime_tier(_user_id uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select t from (
    select tier as t from public.prime_subscriptions where user_id = _user_id and expires_at > now() and tier <> 'icons'
    union all select badge from public.profiles where user_id = _user_id and badge is not null
    union all select 'premium' from public.profiles where user_id = _user_id and premium_until > now()
  ) x
  where _user_id = auth.uid()
  order by case t when 'all_access' then 5 when 'black' then 4 when 'gold' then 3 when 'premium' then 2 when 'blue' then 1 else 0 end desc
  limit 1
$$;

-- Existing paid Prime Blue subscribers keep a blue tick until their month ends.
do $$ begin
  perform set_config('primegram.subscription_sync', 'on', true);
  update public.profiles p set premium_until = s.until
    from (select user_id, max(expires_at) until from public.prime_subscriptions where tier = 'blue' and expires_at > now() group by user_id) s
    where p.user_id = s.user_id and (p.premium_until is null or p.premium_until < s.until);
  perform set_config('primegram.subscription_sync', 'off', true);
end $$;

notify pgrst, 'reload schema';
