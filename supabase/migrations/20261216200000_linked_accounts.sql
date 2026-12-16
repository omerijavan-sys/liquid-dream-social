-- Linked accounts (like Instagram's Accounts Center): two accounts the same person is signed in to on one device
-- can be linked, see each other in the switcher and buy Premium for each other from one wallet.
-- Linking needs both sign-ins: account A makes a short-lived code and account B (signed in on the same device)
-- redeems it, so nobody can link an account they don't control.

create table if not exists public.linked_accounts (
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
create index if not exists linked_accounts_b_idx on public.linked_accounts (user_b);
alter table public.linked_accounts enable row level security;
drop policy if exists "See your own links" on public.linked_accounts;
create policy "See your own links" on public.linked_accounts for select to authenticated
  using (auth.uid() = user_a or auth.uid() = user_b);

create table if not exists public.account_link_codes (
  code text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null default now() + interval '5 minutes'
);
alter table public.account_link_codes enable row level security; -- no policies: only the functions below touch it

create or replace function public.is_linked_account(_a uuid, _b uuid) returns boolean
language sql stable security definer set search_path to 'public' as $$
  select _a = _b or exists (select 1 from public.linked_accounts where user_a = least(_a, _b) and user_b = greatest(_a, _b));
$$;

create or replace function public.account_link_code() returns text
language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _code text;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  delete from public.account_link_codes where user_id = _uid or expires_at < now();
  _code := encode(extensions.gen_random_bytes(18), 'hex');
  insert into public.account_link_codes (code, user_id) values (_code, _uid);
  return _code;
end $$;

create or replace function public.account_link_accept(_code text) returns uuid
language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _other uuid;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  delete from public.account_link_codes where code = _code and expires_at > now() returning user_id into _other;
  if _other is null then raise exception 'This link request has expired. Try again.'; end if;
  if _other = _uid then raise exception 'That''s the same account'; end if;
  if (select count(*) from public.linked_accounts where _uid in (user_a, user_b)) >= 5
     or (select count(*) from public.linked_accounts where _other in (user_a, user_b)) >= 5 then
    raise exception 'An account can be linked to at most 5 others';
  end if;
  insert into public.linked_accounts (user_a, user_b) values (least(_uid, _other), greatest(_uid, _other)) on conflict do nothing;
  return _other;
end $$;

create or replace function public.account_unlink(_other uuid) returns void
language sql security definer set search_path to 'public' as $$
  delete from public.linked_accounts where user_a = least(auth.uid(), _other) and user_b = greatest(auth.uid(), _other);
$$;

create or replace function public.my_linked_accounts()
returns table (user_id uuid, username text, display_name text, avatar_url text, premium_tier text, premium_until timestamptz)
language sql stable security definer set search_path to 'public' as $$
  select p.user_id, p.username, p.display_name, p.avatar_url, p.premium_tier, p.premium_until
  from public.linked_accounts l
  join public.profiles p on p.user_id = case when l.user_a = auth.uid() then l.user_b else l.user_a end
  where auth.uid() in (l.user_a, l.user_b)
  order by l.created_at;
$$;

-- Premium paid from your Prime Coins for yourself or an account linked to you.
create or replace function public.prime_subscribe_for(_tier text, _for uuid)
returns timestamptz
language plpgsql security definer set search_path to 'public' as $$
declare _uid uuid := auth.uid(); _kind text; _price numeric; _until timestamptz; _admin boolean; _name text;
begin
  if _uid is null then raise exception 'Authentication required'; end if;
  _for := coalesce(_for, _uid);
  if not public.is_linked_account(_uid, _for) then raise exception 'You can only buy Premium for yourself or an account linked to you'; end if;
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
    select coalesce('@' || username, display_name, 'linked account') into _name from public.profiles where user_id = _for;
    insert into public.wallet_transactions (user_id, type, amount, counterparty, note)
      values (_uid, 'send', _price, 'Primegram',
        (case _kind when 'icons' then 'App icons' else 'Primegram Premium ' || initcap(_kind) end) || case when _for <> _uid then ' for ' || _name else '' end);
  end if;
  _until := public._grant_premium(_for, _kind, case when _admin and _for = _uid then 36500 else 30 end);
  insert into public.prime_subscriptions (user_id, tier, price, expires_at) values (_for, _kind, _price, _until);
  return _until;
end $$;

create or replace function public.prime_subscribe(_tier text) returns timestamptz
language sql security definer set search_path to 'public' as $$
  select public.prime_subscribe_for(_tier, auth.uid());
$$;

revoke all on function public.is_linked_account(uuid, uuid) from public, anon;
revoke all on function public.account_link_code() from public, anon;
revoke all on function public.account_link_accept(text) from public, anon;
revoke all on function public.account_unlink(uuid) from public, anon;
revoke all on function public.my_linked_accounts() from public, anon;
revoke all on function public.prime_subscribe_for(text, uuid) from public, anon;
grant execute on function public.is_linked_account(uuid, uuid) to authenticated, service_role;
grant execute on function public.account_link_code() to authenticated;
grant execute on function public.account_link_accept(text) to authenticated;
grant execute on function public.account_unlink(uuid) to authenticated;
grant execute on function public.my_linked_accounts() to authenticated;
grant execute on function public.prime_subscribe_for(text, uuid) to authenticated;

-- Story song sticker: where it sits on the story (x, y as 0–1 of the picture), its look ("card", "lyrics" or
-- "hidden") and, for lyrics, the timed lines of the chosen part of the song.
alter table public.posts add column if not exists music_sticker jsonb;
alter table public.posts drop constraint if exists valid_music_sticker;
alter table public.posts add constraint valid_music_sticker check (
  music_sticker is null or (
    jsonb_typeof(music_sticker) = 'object'
    and pg_column_size(music_sticker) <= 16000
    and (music_sticker->>'style') in ('card', 'lyrics', 'hidden')
  )
);
