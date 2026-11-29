-- Creator and Prime subscriptions now require the wallet PIN; creator subscriptions charge only the price the
-- fan saw (_expected_price); paid adult posts need the same 18+ verification as viewing them.
drop function if exists public.creator_subscribe(uuid);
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
    INSERT INTO public.wallet_transactions (user_id, type, amount, counterparty, note) VALUES (_creator_id, 'receive', round(_price * 0.95, 2), _subscriber_name, 'Creator subscription (5% fee)');
  END IF;
  INSERT INTO public.creator_subscriptions (subscriber_id, creator_id, amount, status, started_at, expires_at, canceled_at)
  VALUES (_subscriber, _creator_id, _price, 'active', now(), _expiry, NULL)
  ON CONFLICT (subscriber_id, creator_id) DO UPDATE SET amount = EXCLUDED.amount, status='active', started_at = EXCLUDED.started_at, expires_at = EXCLUDED.expires_at, canceled_at = NULL;
  RETURN _expiry;
END $function$;
revoke all on function public.creator_subscribe(uuid, integer) from public, anon;
grant execute on function public.creator_subscribe(uuid, integer) to authenticated;

create or replace function public.prime_subscribe(_tier text)
 returns timestamp with time zone language plpgsql security definer set search_path to 'public' as $function$
DECLARE _user_id uuid := auth.uid(); _price numeric; _expires_at timestamptz; _admin boolean;
BEGIN
  IF _user_id IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;
  CASE _tier WHEN 'blue' THEN _price := 199; WHEN 'gold' THEN _price := 499; WHEN 'black' THEN _price := 999; WHEN 'all_access' THEN _price := 10000;
    ELSE RAISE EXCEPTION 'Unknown subscription tier'; END CASE;
  _admin := public.has_role(_user_id, 'admin');
  IF NOT _admin THEN
    PERFORM public.wallet_require_pin();
    PERFORM pg_advisory_xact_lock(hashtextextended(_user_id::text, 0));
    IF public.wallet_balance(_user_id) < _price THEN RAISE EXCEPTION 'Insufficient balance — top up your wallet'; END IF;
    INSERT INTO public.wallet_transactions (user_id, type, amount, counterparty, note) VALUES (_user_id, 'send', _price, 'Primegram', 'Prime subscription: ' || _tier);
  END IF;
  INSERT INTO public.prime_subscriptions (user_id, tier, price, expires_at)
  VALUES (_user_id, _tier, _price, CASE WHEN _admin THEN now() + interval '100 years' ELSE now() + interval '30 days' END)
  RETURNING expires_at INTO _expires_at;
  RETURN _expires_at;
END $function$;
revoke all on function public.prime_subscribe(text) from public, anon;

create or replace function public.ppv_unlock(_item uuid)
 returns text language plpgsql security definer set search_path to 'public' as $function$
declare _buyer uuid := auth.uid(); i public.ppv_items; _fee numeric(12,2); _net numeric(12,2); _bname text; _oname text;
begin
  if _buyer is null then raise exception 'Authentication required'; end if;
  select * into i from public.ppv_items where id = _item;
  if i.id is null then raise exception 'This content is no longer available'; end if;
  if i.owner_id = _buyer then return i.media_path; end if;
  if i.kind = 'message' and i.receiver_id <> _buyer then raise exception 'This content was not sent to you'; end if;
  if i.kind = 'post' and exists (select 1 from public.posts p where p.ppv_item_id = _item and p.is_adult)
     and not public.is_adult_verified(_buyer) then
    raise exception 'Verify your age (18+) to unlock this';
  end if;
  if exists (select 1 from public.ppv_unlocks where item_id = _item and buyer_id = _buyer) then return i.media_path; end if;
  perform public.wallet_require_pin();
  perform pg_advisory_xact_lock(hashtextextended(_buyer::text, 0));
  if exists (select 1 from public.ppv_unlocks where item_id = _item and buyer_id = _buyer) then return i.media_path; end if;
  if public.wallet_balance(_buyer) < i.price_kes then raise exception 'Insufficient balance'; end if;
  _fee := round(i.price_kes * 0.15, 2); _net := i.price_kes - _fee;
  select username into _bname from public.profiles where user_id = _buyer;
  select username into _oname from public.profiles where user_id = i.owner_id;
  insert into public.wallet_transactions (user_id, type, amount, counterparty, note) values (_buyer, 'send', i.price_kes, coalesce(_oname, 'Creator'), 'Unlocked paid content');
  insert into public.wallet_transactions (user_id, type, amount, counterparty, note) values (i.owner_id, 'receive', _net, coalesce(_bname, 'Fan'), 'Paid content (15% fee)');
  insert into public.transactions (reference, payment_type, buyer_id, creator_id, gross_kes, platform_fee_kes, creator_net_kes, paystack_fee_kes, channel, status)
    values ('ppv_' || gen_random_uuid()::text, 'ppv', _buyer, i.owner_id, i.price_kes, _fee, _net, 0, 'wallet', 'success');
  insert into public.ppv_unlocks (item_id, buyer_id, price_kes, fee_kes) values (_item, _buyer, i.price_kes, _fee);
  return i.media_path;
end $function$;
revoke all on function public.ppv_unlock(uuid) from public, anon;
