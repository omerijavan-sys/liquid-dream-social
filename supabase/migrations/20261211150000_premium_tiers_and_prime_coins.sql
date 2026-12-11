-- Premium tiers (Meta Verified style), Prime Coins, saved cards and receipts.
--
-- Premium, monthly:  standard 500 KES (blue tick) · pro 5,000 (grey tick) · max 15,000 (gold tick)
--                    · ultra 40,000 (Founder Black tick, every feature).
-- App icons on their own: 100 KES a month.
-- Paid by card through Paystack (renews monthly from the saved card), or one month at a time by M-Pesa or Prime Coins.
-- All of it is paid to Primegram's own Paystack / M-Pesa accounts.
--
-- Prime Coins: the wallet. 1 coin = 50 KES. Coins you buy are spent inside Primegram and can't be withdrawn.
-- Tips (minimum 50 KES: 45 to the creator, 5 to Primegram) and creator subscriptions are paid by M-Pesa or card
-- and Paystack settles the creator's share straight to their M-Pesa or bank, so they no longer move through wallets.

-- ---------------------------------------------------------------- profiles
alter table public.profiles add column if not exists premium_tier text;
alter table public.profiles add column if not exists premium_until timestamptz;
alter table public.profiles add column if not exists icons_until timestamptz;
do $$ begin
  alter table public.profiles add constraint profiles_premium_tier_check check (premium_tier is null or premium_tier in ('standard','pro','max','ultra'));
exception when duplicate_object then null; end $$;

-- Only admins, or the payment code itself, may change badges and paid perks.
create or replace function public.protect_profile_badges()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    new.is_official := old.is_official;
    new.is_verified := old.is_verified;
    new.badge := old.badge;
    new.founding_creator_until := old.founding_creator_until;
    if coalesce(current_setting('primegram.subscription_sync', true), '') <> 'on' then
      new.premium_tier := old.premium_tier;
      new.premium_until := old.premium_until;
      new.icons_until := old.icons_until;
    end if;
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------- prices
create table if not exists public.premium_plans (
  tier text primary key check (tier in ('standard','pro','max','ultra','icons')),
  price_kes integer not null check (price_kes > 0),
  paystack_plan_code text,
  updated_at timestamptz not null default now()
);
alter table public.premium_plans enable row level security;
drop policy if exists "Anyone signed in can read prices" on public.premium_plans;
create policy "Anyone signed in can read prices" on public.premium_plans for select to authenticated using (true);
insert into public.premium_plans (tier, price_kes) values ('standard',500),('pro',5000),('max',15000),('ultra',40000),('icons',100)
  on conflict (tier) do update set price_kes = excluded.price_kes,
    paystack_plan_code = case when public.premium_plans.price_kes = excluded.price_kes then public.premium_plans.paystack_plan_code end,
    updated_at = now();

create or replace function public.premium_level(_tier text) returns int language sql immutable as $$
  select case _tier when 'standard' then 1 when 'pro' then 2 when 'max' then 3 when 'ultra' then 4 else 0 end
$$;

-- What a person currently has: 0 none, 1 standard, 2 pro, 3 max, 4 ultra. Admin-given legacy badges count too.
create or replace function public.premium_level_of(_uid uuid) returns int language sql stable security definer set search_path to 'public' as $$
  select greatest(
    case when public.has_role(_uid, 'admin') then 4 else 0 end,
    coalesce((select case when p.premium_until > now() then public.premium_level(p.premium_tier) else 0 end
              + 0 from public.profiles p where p.user_id = _uid), 0),
    coalesce((select case p.badge when 'blue' then 1 when 'gold' then 3 when 'black' then 4 when 'all_access' then 4 else 0 end
              from public.profiles p where p.user_id = _uid), 0),
    coalesce((select 4 from public.profiles p where p.user_id = _uid and p.is_official), 0)
  )
$$;

-- ---------------------------------------------------------------- billing records (server-written)
create table if not exists public.billing_customers (
  user_id uuid primary key references auth.users(id) on delete cascade,
  customer_code text unique,
  email text,
  updated_at timestamptz not null default now()
);
alter table public.billing_customers enable row level security; -- no policies: only the payment functions use it

create table if not exists public.payment_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  authorization_code text not null,
  signature text,
  brand text, last4 text, exp_month text, exp_year text, bank text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, signature)
);
alter table public.payment_cards enable row level security;
drop policy if exists "See your own cards" on public.payment_cards;
create policy "See your own cards" on public.payment_cards for select to authenticated using (auth.uid() = user_id);
-- The reusable card token never leaves the server: people see only the brand, last 4 digits and expiry.
revoke all on public.payment_cards from anon, authenticated;
grant select (id, user_id, brand, last4, exp_month, exp_year, bank, is_default, created_at) on public.payment_cards to authenticated;

create table if not exists public.premium_billing (
  user_id uuid primary key references auth.users(id) on delete cascade,
  tier text not null,
  subscription_code text,
  email_token text,
  status text not null default 'active', -- active · cancelled · past_due
  next_payment_at timestamptz,
  card_last4 text,
  updated_at timestamptz not null default now()
);
alter table public.premium_billing enable row level security;
drop policy if exists "See your own billing" on public.premium_billing;
create policy "See your own billing" on public.premium_billing for select to authenticated using (auth.uid() = user_id);
revoke all on public.premium_billing from anon, authenticated;
grant select (user_id, tier, status, next_payment_at, card_last4, updated_at) on public.premium_billing to authenticated;

-- Receipts: Paystack payments are kept in public.transactions. Premium and app icons join the allowed kinds.
alter table public.transactions drop constraint if exists transactions_payment_type_check;
alter table public.transactions add constraint transactions_payment_type_check
  check (payment_type in ('tip','subscription','topup','ppv','group_verify','premium'));
alter table public.transactions add column if not exists item text; -- e.g. "Premium Max", "100 Prime Coins"

-- ---------------------------------------------------------------- granting Premium
-- Used by the payment webhook (service role) and by prime_subscribe. Same tier: adds 30 days to what is left.
-- A different tier starts a fresh 30 days.
create or replace function public._grant_premium(_uid uuid, _tier text, _days int default 30)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare _p public.profiles; _until timestamptz;
begin
  if _tier not in ('standard','pro','max','ultra','icons') then raise exception 'Unknown plan'; end if;
  select * into _p from public.profiles where user_id = _uid for update;
  if not found then raise exception 'Profile not found'; end if;
  perform set_config('primegram.subscription_sync', 'on', true);
  if _tier = 'icons' then
    _until := greatest(now(), coalesce(_p.icons_until, now())) + make_interval(days => _days);
    update public.profiles set icons_until = _until where user_id = _uid;
  else
    _until := case when _p.premium_tier = _tier and _p.premium_until > now() then _p.premium_until else now() end + make_interval(days => _days);
    update public.profiles set premium_tier = _tier, premium_until = _until where user_id = _uid;
  end if;
  perform set_config('primegram.subscription_sync', 'off', true);
  return _until;
end $$;
revoke all on function public._grant_premium(uuid, text, int) from public, anon, authenticated;
grant execute on function public._grant_premium(uuid, text, int) to service_role;

-- One month of a plan paid with Prime Coins (no automatic renewal). Older apps send blue/gold/black/all_access.
create or replace function public.prime_subscribe(_tier text)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _kind text; _price numeric; _until timestamptz; _admin boolean;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  _kind := case _tier when 'blue' then 'standard' when 'gold' then 'max' when 'black' then 'ultra' when 'all_access' then 'ultra' else _tier end;
  select price_kes into _price from public.premium_plans where tier = _kind;
  if _price is null then raise exception 'Unknown plan'; end if;
  _admin := public.has_role(_uid, 'admin');
  if not _admin then
    perform public.wallet_require_pin();
    perform pg_advisory_xact_lock(hashtextextended(_uid::text, 0));
    if public.wallet_balance(_uid) < _price then
      raise exception 'Not enough Prime Coins: this costs % coins', round(_price / 50, 2);
    end if;
    insert into public.wallet_transactions (user_id, type, amount, counterparty, note)
      values (_uid, 'send', _price, 'Primegram', case _kind when 'icons' then 'App icons' else 'Primegram Premium ' || initcap(_kind) end);
  end if;
  _until := public._grant_premium(_uid, _kind, case when _admin then 36500 else 30 end);
  insert into public.prime_subscriptions (user_id, tier, price, expires_at) values (_uid, _kind, _price, _until);
  return _until;
end $$;

-- Your plan name, for the app: the active Premium tier, else an older subscription or an admin badge.
create or replace function public.prime_tier(_user_id uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select t from (
    select premium_tier as t, 10 + public.premium_level(premium_tier) as r from public.profiles where user_id = _user_id and premium_until > now()
    union all select tier, 1 from public.prime_subscriptions where user_id = _user_id and expires_at > now() and tier in ('blue','gold','black','all_access')
    union all select badge, 1 from public.profiles where user_id = _user_id and badge is not null
  ) x
  where _user_id = auth.uid() and t is not null
  order by r desc limit 1
$$;

-- ---------------------------------------------------------------- perks
-- Free boosts each 30 days: Pro 3 Starter; Max 10 Starter or Explore; Ultra unlimited of any kind.
create or replace function public.prime_boost(_post_id uuid, _tier text)
returns uuid language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _price numeric; _views int; _place text; _id uuid; _lvl int; _free_used int; _free boolean := false;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  if not exists (select 1 from posts where id = _post_id and user_id = _uid) then raise exception 'You can only boost your own posts'; end if;
  case _tier
    when 'starter' then _price := 30; _views := 300; _place := 'feed';
    when 'explore' then _price := 100; _views := 1500; _place := 'explore_top';
    when 'trending' then _price := 300; _views := 5000; _place := 'trending_kisumu';
    else raise exception 'Unknown boost';
  end case;
  _lvl := public.premium_level_of(_uid);
  select count(*) into _free_used from post_boosts where user_id = _uid and price = 0 and created_at > now() - interval '30 days';
  if _lvl >= 4 then _free := true;
  elsif _lvl = 3 and _tier in ('starter','explore') and _free_used < 10 then _free := true;
  elsif _lvl = 2 and _tier = 'starter' and _free_used < 3 then _free := true;
  end if;
  if not _free then perform public._wallet_spend(_uid, _price, 'Boost: ' || _tier); end if;
  insert into post_boosts(post_id, user_id, tier, price, target_views, placement)
    values (_post_id, _uid, _tier, case when _free then 0 else _price end, _views, _place) returning id into _id;
  return _id;
end $$;

-- Crush reveals are free on Max and Ultra.
create or replace function public.crush_reveal(_crush_id uuid)
returns text language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _sender uuid;
begin
  select sender_id into _sender from crushes where id = _crush_id and target_id = _uid and revealed = false;
  if _sender is null then raise exception 'Crush not found'; end if;
  if public.premium_level_of(_uid) < 3 then perform public._wallet_spend(_uid, 30, 'Crush reveal'); end if;
  update crushes set revealed = true where id = _crush_id;
  return (select username from profiles where user_id = _sender);
end $$;

-- ---------------------------------------------------------------- Prime Coins
-- Tips and creator subscriptions no longer move through wallets (bought coins can't become withdrawable money).
create or replace function public.prime_tip(_recipient uuid, _amount numeric)
returns numeric language plpgsql security definer set search_path to 'public' as $$
begin
  raise exception 'Tips are paid by M-Pesa or card so they go straight to the creator. Update the app and try again.';
end $$;

create or replace function public.creator_subscribe(_creator_id uuid, _expected_price integer default null)
returns timestamptz language plpgsql security definer set search_path to 'public' as $$
begin
  raise exception 'Subscriptions to creators are paid by M-Pesa or card. Update the app and try again.';
end $$;

-- What you can still withdraw: only creator earnings that reached your wallet before Prime Coins.
create or replace function public.wallet_withdrawable(_uid uuid default auth.uid())
returns numeric language sql stable security definer set search_path to 'public' as $$
  select greatest(0, least(
    public.wallet_balance(_uid),
    coalesce((select sum(amount) from public.wallet_transactions
              where user_id = _uid and type = 'receive' and (note like 'Creator tip%' or note like 'Creator subscription%' or note like 'Tip%')
                and created_at < timestamptz '2026-12-12 00:00:00+03'), 0)
    - coalesce((select sum(amount) from public.withdrawal_requests where user_id = _uid and status in ('pending','paid')), 0)
  ))
  where _uid = auth.uid() or public.has_role(auth.uid(), 'admin')
$$;

-- Same checks as before, plus: bought Prime Coins can't be withdrawn.
do $$
declare _def text;
begin
  _def := pg_get_functiondef('public.wallet_request_withdrawal(numeric, text)'::regprocedure);
  _def := replace(_def,
    $x$if public.wallet_balance(_uid) < _amt then raise exception 'Insufficient balance'; end if;$x$,
    $x$if public.wallet_balance(_uid) < _amt then raise exception 'Insufficient balance'; end if;
  if public.wallet_withdrawable(_uid) < _amt then raise exception 'Prime Coins can''t be withdrawn. You can withdraw up to KES % of earlier creator earnings.', public.wallet_withdrawable(_uid); end if;$x$);
  if position('wallet_withdrawable' in _def) = 0 then raise exception 'wallet_request_withdrawal changed; update this migration'; end if;
  execute _def;
end $$;

-- ---------------------------------------------------------------- receipts for admins
create or replace function public.admin_receipts(_limit int default 100, _offset int default 0, _kind text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  return coalesce((select jsonb_agg(r order by r.at desc) from (
    select * from (
      select t.reference, t.payment_type as kind, coalesce(t.item, t.payment_type) as item, t.gross_kes as amount,
             t.platform_fee_kes as primegram_kes, t.creator_net_kes as creator_kes, t.paystack_fee_kes as processor_fee_kes,
             coalesce(t.channel, 'paystack') as channel, t.status, t.created_at as at,
             b.username as payer, c.username as creator
        from public.transactions t
        left join public.profiles b on b.user_id = t.buyer_id
        left join public.profiles c on c.user_id = t.creator_id
      union all
      select coalesce(m.mpesa_receipt, m.id::text), 'topup', 'Prime Coins (M-Pesa)', m.amount::numeric, 0, 0, 0,
             'mpesa', m.status, coalesce(m.paid_at, m.created_at), p.username, null
        from public.mpesa_topups m left join public.profiles p on p.user_id = m.user_id
        where m.status = 'paid'
      union all
      select s.id::text, 'premium', 'Paid with Prime Coins: ' || s.tier, s.price, s.price, 0, 0,
             'prime_coins', 'success', s.created_at, p.username, null
        from public.prime_subscriptions s left join public.profiles p on p.user_id = s.user_id
        where not public.has_role(s.user_id, 'admin')
    ) all_rows
    where _kind is null or all_rows.kind = _kind
    order by at desc limit least(greatest(_limit, 1), 500) offset greatest(_offset, 0)
  ) r), '[]'::jsonb);
end $$;

-- Existing paid Prime Blue subscribers become Standard until their month ends.
do $$ begin
  perform set_config('primegram.subscription_sync', 'on', true);
  update public.profiles p set premium_tier = 'standard', premium_until = s.until
    from (select user_id, max(expires_at) until from public.prime_subscriptions where tier = 'blue' and expires_at > now() group by user_id) s
    where p.user_id = s.user_id and (p.premium_until is null or p.premium_until < s.until);
  perform set_config('primegram.subscription_sync', 'off', true);
end $$;

notify pgrst, 'reload schema';
