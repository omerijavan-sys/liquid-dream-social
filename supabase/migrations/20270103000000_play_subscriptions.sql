-- Google Play subscriptions for Primegram X and PIXEL. Only the play-billing function writes here, after
-- asking Google about the purchase. Paystack plans keep working beside them.
create table public.play_purchases (
  token_hash text primary key,
  app text not null check (app in ('primegram', 'pixel')),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id text not null,
  token text not null,
  state text not null,
  entitled boolean not null,
  expires_at timestamptz,
  updated_at timestamptz not null default now()
);
create index play_purchases_user on public.play_purchases (user_id, app);
alter table public.play_purchases enable row level security;
revoke all on public.play_purchases from anon, authenticated;

-- What Play last gave someone, so that ending a Play plan never takes away one paid for another way.
create table public.play_grants (
  app text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  plan text not null,
  until timestamptz not null,
  primary key (app, user_id)
);
alter table public.play_grants enable row level security;
revoke all on public.play_grants from anon, authenticated;

create or replace function public.apply_play_subscription(_app text, _user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  _plan text; _until timestamptz; _level int;
  _cur text; _cur_until timestamptz; _cur_level int := 0;
  _mine public.play_grants;
  _from_play boolean;
begin
  perform pg_advisory_xact_lock(hashtextextended('play:' || _app || _user, 0));
  select split_part(p.product_id, '_', 2), p.expires_at into _plan, _until
    from public.play_purchases p
    where p.app = _app and p.user_id = _user and p.entitled and p.expires_at > now()
    order by array_position(array['standard','pro','max','ultra','spark','nova','eclipse'], split_part(p.product_id, '_', 2)) desc, p.expires_at desc
    limit 1;
  select * into _mine from public.play_grants g where g.app = _app and g.user_id = _user;

  if _app = 'primegram' then
    select premium_tier, premium_until into _cur, _cur_until from public.profiles where user_id = _user for update;
    if not found then return; end if;
    _level := coalesce(array_position(array['standard','pro','max','ultra'], _plan), 0);
    if _cur_until > now() then _cur_level := coalesce(array_position(array['standard','pro','max','ultra'], _cur), 0); end if;
  else
    select plan, expires_at into _cur, _cur_until from pixel.memberships where user_id = _user for update;
    _level := coalesce((select level from pixel.plans where plan = _plan), 0);
    if _cur_until > now() then _cur_level := coalesce((select level from pixel.plans where plan = _cur), 0); end if;
  end if;
  _from_play := _mine.plan is not null and _mine.plan = _cur and _mine.until = _cur_until;

  if _plan is not null then
    if not coalesce(_from_play or _level > _cur_level or (_level = _cur_level and _until > _cur_until), false) then return; end if;
  elsif not coalesce(_from_play, false) then
    return;
  end if;

  if _app = 'primegram' then
    perform set_config('primegram.subscription_sync', 'on', true);
    update public.profiles set premium_tier = coalesce(_plan, premium_tier), premium_until = coalesce(_until, now()) where user_id = _user;
    perform set_config('primegram.subscription_sync', 'off', true);
  elsif _plan is not null then
    insert into pixel.memberships (user_id, plan, expires_at) values (_user, _plan, _until)
      on conflict (user_id) do update set plan = excluded.plan, expires_at = excluded.expires_at, updated_at = now();
  else
    update pixel.memberships set expires_at = now(), updated_at = now() where user_id = _user;
  end if;

  if _plan is null then
    delete from public.play_grants where app = _app and user_id = _user;
  else
    insert into public.play_grants (app, user_id, plan, until) values (_app, _user, _plan, _until)
      on conflict (app, user_id) do update set plan = excluded.plan, until = excluded.until;
  end if;
end $$;
revoke all on function public.apply_play_subscription(text, uuid) from public, anon, authenticated;
grant execute on function public.apply_play_subscription(text, uuid) to service_role;
