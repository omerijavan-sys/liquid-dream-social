-- Boost Aura: Aura point packs, paid from the Prime Coins wallet.
-- Bought points add to a person's Aura score, so they count toward Aura level, rank and the leaderboard.
-- The prices and points below are placeholders: change them by editing rows in public.aura_packs (no code change needed),
-- or hide a pack with active = false.

create table if not exists public.aura_packs (
  id text primary key,
  name text not null,
  points integer not null check (points > 0),
  price_kes numeric not null check (price_kes > 0),
  sort integer not null default 0,
  active boolean not null default true
);
alter table public.aura_packs enable row level security;
drop policy if exists "Active aura packs are readable" on public.aura_packs;
create policy "Active aura packs are readable" on public.aura_packs for select to authenticated using (active);

insert into public.aura_packs (id, name, points, price_kes, sort) values
  ('glow',    'Aura Glow',      250,   50, 1),
  ('radiant', 'Aura Radiant',  1500,  250, 2),
  ('blazing', 'Aura Blazing',  3500,  500, 3),
  ('legend',  'Aura Legend',   8000, 1000, 4)
on conflict (id) do nothing;

create table if not exists public.aura_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  pack_id text not null references public.aura_packs(id),
  points integer not null check (points > 0),
  price numeric not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_aura_purchases_user_id on public.aura_purchases (user_id);
create index if not exists idx_aura_purchases_pack_id on public.aura_purchases (pack_id);
alter table public.aura_purchases enable row level security;
-- People can see their own purchases. Nobody writes rows directly: buy_aura_pack() does.
drop policy if exists "Own aura purchases are readable" on public.aura_purchases;
create policy "Own aura purchases are readable" on public.aura_purchases for select to authenticated using (user_id = (select auth.uid()));

-- Buy a pack: spends the pack price from the wallet (errors if the balance is too low), then adds the points.
create or replace function public.buy_aura_pack(_pack text)
returns integer language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _points int; _price numeric; _name text;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  select points, price_kes, name into _points, _price, _name from aura_packs where id = _pack and active;
  if _points is null then raise exception 'Unknown Aura pack'; end if;
  perform public._wallet_spend(_uid, _price, 'Aura pack: ' || _name);
  -- _wallet_spend charges admins nothing, so record their packs as free to keep revenue honest.
  insert into aura_purchases (user_id, pack_id, points, price)
    values (_uid, _pack, _points, case when public.has_role(_uid, 'admin') then 0 else _price end);
  return _points;
end $$;
revoke execute on function public.buy_aura_pack(text) from public, anon;
grant execute on function public.buy_aura_pack(text) to authenticated;

-- Aura = engagement (as before) + bought Aura points.
create or replace function public.aura_scores() returns table(user_id uuid, aura bigint)
language sql stable security definer set search_path = '' as $$
  with parts as (
    select p.user_id u, sum(coalesce(p.likes_count,0) * 5 + coalesce(p.views_count,0))::bigint a from public.posts p group by 1
    union all select po.user_id, count(*) * 10 from public.post_comments c join public.posts po on po.id = c.post_id group by 1
    union all select r.user_id, sum(coalesce(r.likes_count,0) * 6 + coalesce(r.views_count,0))::bigint from public.reels r where r.source_post_id is null group by 1
    union all select r.user_id, count(*) * 10 from public.reel_comments c join public.reels r on r.id = c.reel_id where r.source_post_id is null group by 1
    union all select ap.user_id, sum(ap.points)::bigint from public.aura_purchases ap group by 1
  ) select u, sum(a)::bigint from parts group by u $$;
revoke execute on function public.aura_scores() from public, anon, authenticated;

-- Admin revenue: Aura packs get their own line (kind 'aura').
create or replace function public.admin_revenue()
 returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare _res jsonb;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only'; end if;
  with ev as (
    select 'Primegram plan ('||coalesce(tier,'plan')||')' as source, 'plan' as kind, price::numeric as amount, created_at as at, user_id as who from public.prime_subscriptions
    union all
    select 'Post boost', 'boost', price::numeric, created_at, user_id from public.post_boosts
    union all
    select 'Aura pack', 'aura', price::numeric, created_at, user_id from public.aura_purchases
    union all
    select 'Platform fee · '||coalesce(payment_type,'payment'), 'fee', platform_fee_kes::numeric, created_at, buyer_id
      from public.transactions where status = 'success' and coalesce(payment_type,'') <> 'topup' and coalesce(platform_fee_kes,0) > 0
  )
  select jsonb_build_object(
    'total', coalesce((select sum(amount) from ev),0),
    'last30', coalesce((select sum(amount) from ev where at > now() - interval '30 days'),0),
    'today', coalesce((select sum(amount) from ev where at >= date_trunc('day', now())),0),
    'by_kind', coalesce((select jsonb_object_agg(kind, s) from (select kind, sum(amount) s from ev group by kind) k),'{}'::jsonb),
    'gross_volume', coalesce((select sum(gross_kes) from public.transactions where status='success' and coalesce(payment_type,'')<>'topup'),0),
    'paystack_fees', coalesce((select sum(paystack_fee_kes) from public.transactions where status='success'),0),
    'creator_payouts_owed', coalesce((select sum(amount) from public.withdrawal_requests where status='pending'),0),
    'creator_payouts_paid', coalesce((select sum(amount) from public.withdrawal_requests where status='paid'),0),
    'months', coalesce((select jsonb_agg(jsonb_build_object('m', m, 'amount', s) order by m) from (select to_char(date_trunc('month', at),'YYYY-MM') m, sum(amount) s from ev group by 1) x),'[]'::jsonb),
    'recent', coalesce((select jsonb_agg(r) from (select ev.source, ev.kind, ev.amount, ev.at, p.username from ev left join public.profiles p on p.user_id = ev.who order by ev.at desc limit 40) r),'[]'::jsonb)
  ) into _res;
  return _res;
end $function$;
