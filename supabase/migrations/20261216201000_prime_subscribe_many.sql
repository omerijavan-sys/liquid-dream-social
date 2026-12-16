-- Premium for several of your linked accounts in one payment: one PIN, one balance check, one receipt line per account.
create or replace function public.prime_subscribe_many(_tier text, _for uuid[])
returns timestamptz
language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _kind text; _price numeric; _until timestamptz; _last timestamptz; _admin boolean; _name text; _ids uuid[]; _id uuid;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  select array_agg(distinct x) into _ids from unnest(coalesce(_for, array[_uid])) x where x is not null;
  if _ids is null or array_length(_ids, 1) < 1 then _ids := array[_uid]; end if;
  if array_length(_ids, 1) > 6 then raise exception 'Pick up to 6 of your accounts'; end if;
  foreach _id in array _ids loop
    if not public.is_linked_account(_uid, _id) then raise exception 'You can only buy Premium for yourself or an account linked to you'; end if;
  end loop;
  _kind := case _tier when 'blue' then 'standard' when 'gold' then 'max' when 'black' then 'ultra' when 'all_access' then 'ultra' else _tier end;
  select price_kes into _price from public.premium_plans where tier = _kind;
  if _price is null then raise exception 'Unknown plan'; end if;
  _admin := public.has_role(_uid, 'admin');
  if not _admin then
    perform public.wallet_require_pin();
    perform pg_advisory_xact_lock(hashtextextended(_uid::text, 0));
    if public.wallet_balance(_uid) < _price * array_length(_ids, 1) then
      raise exception 'Not enough Prime Coins: this costs % coins', round(_price * array_length(_ids, 1) / 50, 2);
    end if;
  end if;
  foreach _id in array _ids loop
    if not _admin then
      select coalesce('@' || username, display_name, 'linked account') into _name from public.profiles where user_id = _id;
      insert into public.wallet_transactions (user_id, type, amount, counterparty, note)
        values (_uid, 'send', _price, 'Primegram',
          (case _kind when 'icons' then 'App icons' else 'Primegram Premium ' || initcap(_kind) end) || case when _id <> _uid then ' for ' || _name else '' end);
    end if;
    _until := public._grant_premium(_id, _kind, case when _admin and _id = _uid then 36500 else 30 end);
    insert into public.prime_subscriptions (user_id, tier, price, expires_at) values (_id, _kind, _price, _until);
    if _id = _uid or _last is null then _last := _until; end if;
  end loop;
  return _last;
end $$;

create or replace function public.prime_subscribe_for(_tier text, _for uuid) returns timestamptz
language sql security definer set search_path to 'public' as $$
  select public.prime_subscribe_many(_tier, array[coalesce(_for, auth.uid())]);
$$;

revoke all on function public.prime_subscribe_many(text, uuid[]) from public, anon;
grant execute on function public.prime_subscribe_many(text, uuid[]) to authenticated;
