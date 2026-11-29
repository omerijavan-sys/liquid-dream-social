-- Founding creators: for 3 months they keep 100% of tips, live gifts and subscriptions (no 5% Primegram fee).
alter table public.profiles add column if not exists founding_creator_until timestamptz;

-- only admins may change it (same guard as badges)
create or replace function public.protect_profile_badges() returns trigger language plpgsql security definer set search_path to 'public' as $function$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    NEW.is_official := OLD.is_official;
    NEW.is_verified := OLD.is_verified;
    NEW.badge := OLD.badge;
    NEW.founding_creator_until := OLD.founding_creator_until;
  END IF;
  RETURN NEW;
END;
$function$;

create or replace function public.creator_fee_rate(_creator uuid) returns numeric language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from profiles where user_id = _creator and founding_creator_until > now()) then 0 else 0.05 end;
$$;
revoke all on function public.creator_fee_rate(uuid) from public, anon, authenticated;

create or replace function public.admin_set_founding_creator(_user uuid, _on boolean) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare _until timestamptz;
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  _until := case when _on then now() + interval '90 days' else null end;
  update profiles set founding_creator_until = _until where user_id = _user;
  return _until;
end $$;
revoke all on function public.admin_set_founding_creator(uuid, boolean) from public, anon;
grant execute on function public.admin_set_founding_creator(uuid, boolean) to authenticated;

create or replace function public.prime_tip(_recipient uuid, _amount numeric) returns numeric
language plpgsql security definer set search_path to 'public' as $function$
declare
  _sender uuid := auth.uid();
  _amount_to_send numeric(12,2) := round(_amount, 2);
  _creator_name text; _sender_name text; _net numeric(12,2); _fee numeric := public.creator_fee_rate(_recipient);
begin
  if _sender is null then raise exception 'Authentication required'; end if;
  if _amount_to_send is null or _amount_to_send not in (5, 20, 50, 100, 500, 1000) then raise exception 'Pick a valid tip amount'; end if;
  if _sender = _recipient then raise exception 'You cannot tip your own content'; end if;
  select username into _creator_name from public.profiles where user_id = _recipient;
  if not found then raise exception 'Creator not found'; end if;
  perform public.wallet_require_pin();
  perform pg_advisory_xact_lock(hashtextextended(_sender::text, 0));
  if public.wallet_balance(_sender) < _amount_to_send then raise exception 'Insufficient balance'; end if;
  select username into _sender_name from public.profiles where user_id = _sender;
  _net := round(_amount_to_send * (1 - _fee), 2);
  insert into public.wallet_transactions (user_id, type, amount, counterparty, note) values (_sender, 'send', _amount_to_send, coalesce(_creator_name, 'Primegram creator'), 'Creator tip');
  insert into public.wallet_transactions (user_id, type, amount, counterparty, note) values (_recipient, 'receive', _net, coalesce(_sender_name, 'Primegram member'), case when _fee = 0 then 'Creator tip (founding creator, no fee)' else 'Creator tip (5% fee)' end);
  return _net;
end $function$;

create or replace function public.live_send_gift(_stream uuid, _amount numeric, _gift text) returns numeric
language plpgsql security definer set search_path to 'public' as $function$
declare _sender uuid := auth.uid(); _host uuid; _amt numeric(12,2) := round(_amount, 2); _sname text; _hname text; _status text; _net numeric(12,2); _fee numeric;
begin
  if _sender is null then raise exception 'Authentication required'; end if;
  if _amt is null or _amt not in (10, 20, 50, 100, 200, 500, 1000, 5000) then raise exception 'Pick a valid gift'; end if;
  select host_id, status into _host, _status from public.live_streams where id = _stream;
  if _host is null then raise exception 'Live not found'; end if;
  if _status <> 'live' then raise exception 'This live has ended'; end if;
  if _host = _sender then raise exception 'You cannot gift yourself'; end if;
  perform public.wallet_require_pin();
  perform pg_advisory_xact_lock(hashtextextended(_sender::text, 0));
  if public.wallet_balance(_sender) < _amt then raise exception 'Insufficient balance'; end if;
  _fee := public.creator_fee_rate(_host);
  _net := round(_amt * (1 - _fee), 2);
  select username into _sname from public.profiles where user_id = _sender;
  select username into _hname from public.profiles where user_id = _host;
  insert into public.wallet_transactions (user_id, type, amount, counterparty, note) values (_sender, 'send', _amt, coalesce(_hname, 'Host'), 'Live gift');
  insert into public.wallet_transactions (user_id, type, amount, counterparty, note) values (_host, 'receive', _net, coalesce(_sname, 'Viewer'), case when _fee = 0 then 'Live gift (founding creator, no fee)' else 'Live gift (5% fee)' end);
  insert into public.live_comments (stream_id, user_id, content) values (_stream, _sender, '🎁 ' || coalesce(nullif(left(_gift, 24), ''), 'Gift') || ' · KES ' || _amt::text);
  return _net;
end $function$;

create or replace function public.creator_subscribe(_creator_id uuid, _expected_price integer default null)
 returns timestamp with time zone language plpgsql security definer set search_path to 'public' as $function$
DECLARE _subscriber uuid := auth.uid(); _price integer; _expiry timestamptz := now() + interval '1 month'; _subscriber_name text; _admin boolean;
BEGIN
  IF _subscriber IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  IF _subscriber = _creator_id THEN RAISE EXCEPTION 'You cannot subscribe to yourself'; END IF;
  _admin := public.has_role(_subscriber, 'admin');
  PERFORM pg_advisory_xact_lock(hashtextextended(_subscriber::text, 0));
  SELECT monthly_price INTO _price FROM public.creator_profiles WHERE user_id = _creator_id;
  IF _price IS NULL THEN RAISE EXCEPTION 'This account is not registered as a creator'; END IF;
  IF _expected_price IS NOT NULL AND _expected_price <> _price THEN
    RAISE EXCEPTION 'The subscription price just changed to % KES. Check it and try again.', _price;
  END IF;
  IF EXISTS (SELECT 1 FROM public.creator_subscriptions WHERE subscriber_id = _subscriber AND creator_id = _creator_id AND status = 'active' AND expires_at > now())
    THEN RAISE EXCEPTION 'You already have an active subscription'; END IF;
  IF NOT _admin THEN
    PERFORM public.wallet_require_pin();
    IF public.wallet_balance(_subscriber) < _price THEN RAISE EXCEPTION 'Insufficient balance — top up your wallet'; END IF;
    INSERT INTO public.wallet_transactions (user_id, type, amount, counterparty, note) VALUES (_subscriber, 'send', _price, 'Primegram', 'Creator subscription');
    SELECT username INTO _subscriber_name FROM public.profiles WHERE user_id = _subscriber;
    INSERT INTO public.wallet_transactions (user_id, type, amount, counterparty, note) VALUES (_creator_id, 'receive', round(_price * (1 - public.creator_fee_rate(_creator_id)), 2), _subscriber_name, case when public.creator_fee_rate(_creator_id) = 0 then 'Creator subscription (founding creator, no fee)' else 'Creator subscription (5% fee)' end);
  END IF;
  INSERT INTO public.creator_subscriptions (subscriber_id, creator_id, amount, status, started_at, expires_at, canceled_at)
  VALUES (_subscriber, _creator_id, _price, 'active', now(), _expiry, NULL)
  ON CONFLICT (subscriber_id, creator_id) DO UPDATE SET amount = EXCLUDED.amount, status='active', started_at = EXCLUDED.started_at, expires_at = EXCLUDED.expires_at, canceled_at = NULL;
  RETURN _expiry;
END $function$;
revoke all on function public.creator_subscribe(uuid, integer) from public, anon;
grant execute on function public.creator_subscribe(uuid, integer) to authenticated;
