-- Fundraisers. Donations are paid through Paystack straight to the organizer's payout account (the same split-payment
-- path tips use), so Primegram never holds the money. Primegram keeps a flat 10%, like tips.
-- Only adults (18+) with an active payout account can start one. The app and the browser can never write these
-- tables directly: creating, editing, ending, pausing and recording donations all go through the functions below.

create table if not exists public.fundraisers (
  id uuid primary key default gen_random_uuid(),
  organizer_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 3 and 80),
  story text not null check (char_length(story) between 10 and 2000),
  goal_kes numeric(12,2) not null check (goal_kes between 1000 and 1000000),
  ends_at timestamptz not null,
  status text not null default 'active' check (status in ('active', 'ended', 'paused')),
  raised_kes numeric(12,2) not null default 0 check (raised_kes >= 0),
  donors_count integer not null default 0 check (donors_count >= 0),
  created_at timestamptz not null default now()
);
create index if not exists fundraisers_organizer on public.fundraisers (organizer_id, created_at desc);
create index if not exists fundraisers_active on public.fundraisers (created_at desc) where status = 'active';

create table if not exists public.fundraiser_donations (
  id uuid primary key default gen_random_uuid(),
  fundraiser_id uuid not null references public.fundraisers(id) on delete cascade,
  donor_id uuid not null references auth.users(id) on delete cascade,
  reference text not null unique,
  amount_kes numeric(12,2) not null check (amount_kes > 0),
  anonymous boolean not null default false,
  message text check (message is null or char_length(message) <= 200),
  created_at timestamptz not null default now()
);
create index if not exists fundraiser_donations_f on public.fundraiser_donations (fundraiser_id, created_at desc);

alter table public.fundraisers enable row level security;
alter table public.fundraiser_donations enable row level security;
revoke all on public.fundraisers, public.fundraiser_donations from anon, authenticated;
grant select on public.fundraisers, public.fundraiser_donations to authenticated;

-- Everyone signed in can read active and ended fundraisers (not across a block). Paused ones are visible to the
-- organizer and admins only.
drop policy if exists "Fundraisers: read" on public.fundraisers;
create policy "Fundraisers: read" on public.fundraisers for select to authenticated using (
  organizer_id = auth.uid()
  or public.has_role(auth.uid(), 'admin')
  or (status in ('active', 'ended')
      and not exists (select 1 from public.user_blocks b where (b.blocker_id = auth.uid() and b.blocked_id = organizer_id) or (b.blocker_id = organizer_id and b.blocked_id = auth.uid())))
);
-- Donors can read their own donations. Everyone else sees donors only through fundraiser_donors().
drop policy if exists "Donations: own" on public.fundraiser_donations;
create policy "Donations: own" on public.fundraiser_donations for select to authenticated using (donor_id = auth.uid());

alter table public.transactions drop constraint if exists transactions_payment_type_check;
alter table public.transactions add constraint transactions_payment_type_check
  check (payment_type in ('tip','subscription','topup','ppv','group_verify','premium','gift','fundraiser'));

-- ---------------------------------------------------------------- who may start one
-- Returns why the caller can't, or null when they can.
create or replace function public.fundraiser_block_reason(_uid uuid) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if _uid is null then return 'Sign in first'; end if;
  if not exists (select 1 from public.user_birthdates where user_id = _uid) then return 'Add your date of birth in Settings first. Organizers must be 18 or older.'; end if;
  if not public._is_adult(_uid) then return 'You must be 18 or older to start a fundraiser.'; end if;
  if not exists (select 1 from public.creator_payout_accounts a where a.user_id = _uid and a.active and a.paystack_subaccount_code is not null) then
    return 'Set up payouts first, so donations can go straight to you.';
  end if;
  if (select count(*) from public.fundraisers f where f.organizer_id = _uid and f.status = 'active' and f.ends_at > now()) >= 3 then
    return 'You can run up to 3 fundraisers at a time.';
  end if;
  return null;
end $$;

create or replace function public.my_fundraiser_eligibility() returns text
language sql stable security definer set search_path = public as $$ select public.fundraiser_block_reason(auth.uid()) $$;

create or replace function public.create_fundraiser(_title text, _story text, _goal numeric, _days integer) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); why text; fid uuid;
begin
  why := public.fundraiser_block_reason(me);
  if why is not null then raise exception '%', why using errcode = '42501'; end if;
  _title := btrim(coalesce(_title, '')); _story := btrim(coalesce(_story, ''));
  if char_length(_title) < 3 or char_length(_title) > 80 then raise exception 'Give it a title of 3 to 80 characters' using errcode = '22023'; end if;
  if char_length(_story) < 10 or char_length(_story) > 2000 then raise exception 'Tell the story in 10 to 2000 characters' using errcode = '22023'; end if;
  if _goal is null or _goal < 1000 or _goal > 1000000 then raise exception 'The goal must be between 1,000 and 1,000,000 KES' using errcode = '22023'; end if;
  if _days is null or _days < 1 or _days > 90 then raise exception 'Pick 1 to 90 days' using errcode = '22023'; end if;
  insert into public.fundraisers (organizer_id, title, story, goal_kes, ends_at)
  values (me, _title, _story, round(_goal, 2), now() + make_interval(days => _days)) returning id into fid;
  return fid;
end $$;

-- The organizer can fix the wording while it runs. The goal can only go up, never below what was raised.
create or replace function public.update_fundraiser(_id uuid, _title text, _story text, _goal numeric) returns void
language plpgsql security definer set search_path = public as $$
declare f public.fundraisers;
begin
  select * into f from public.fundraisers where id = _id and organizer_id = auth.uid();
  if not found then raise exception 'Not your fundraiser' using errcode = '42501'; end if;
  if f.status <> 'active' then raise exception 'This fundraiser is not running' using errcode = '42501'; end if;
  _title := btrim(coalesce(_title, f.title)); _story := btrim(coalesce(_story, f.story));
  if char_length(_title) < 3 or char_length(_title) > 80 or char_length(_story) < 10 or char_length(_story) > 2000 then
    raise exception 'Check the title and story length' using errcode = '22023';
  end if;
  if _goal is not null and (_goal < f.goal_kes or _goal > 1000000) then raise exception 'The goal can only go up, to at most 1,000,000 KES' using errcode = '22023'; end if;
  update public.fundraisers set title = _title, story = _story, goal_kes = coalesce(round(_goal, 2), goal_kes) where id = _id;
end $$;

create or replace function public.end_fundraiser(_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update public.fundraisers set status = 'ended', ends_at = least(ends_at, now()) where id = _id and organizer_id = auth.uid() and status = 'active';
  if not found then raise exception 'Nothing to end' using errcode = '42501'; end if;
end $$;

create or replace function public.admin_set_fundraiser_status(_id uuid, _status text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then raise exception 'Admins only' using errcode = '42501'; end if;
  if _status not in ('active', 'paused', 'ended') then raise exception 'Bad status' using errcode = '22023'; end if;
  update public.fundraisers set status = _status where id = _id;
end $$;

-- The donor list people see. Anonymous donors never show a name or id, to anyone, the organizer included.
create or replace function public.fundraiser_donors(_id uuid, _limit integer default 50)
returns table (donor_id uuid, amount_kes numeric, message text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select case when d.anonymous then null else d.donor_id end, d.amount_kes, d.message, d.created_at
  from public.fundraiser_donations d
  join public.fundraisers f on f.id = d.fundraiser_id
  where d.fundraiser_id = _id and auth.uid() is not null
    and (f.organizer_id = auth.uid() or public.has_role(auth.uid(), 'admin') or f.status in ('active', 'ended'))
  order by d.created_at desc
  limit least(greatest(coalesce(_limit, 50), 1), 100)
$$;

-- Called only by the payment webhook (service role) after Paystack confirms a payment. Safe to call twice.
create or replace function public.record_fundraiser_donation(_reference text, _fundraiser uuid, _donor uuid, _amount numeric, _anonymous boolean, _message text) returns boolean
language plpgsql security definer set search_path = public as $$
declare _new uuid;
begin
  if _amount is null or _amount <= 0 then return false; end if;
  if not exists (select 1 from public.fundraisers where id = _fundraiser) then return false; end if;
  insert into public.fundraiser_donations (fundraiser_id, donor_id, reference, amount_kes, anonymous, message)
  values (_fundraiser, _donor, _reference, _amount, coalesce(_anonymous, false), nullif(left(btrim(coalesce(_message, '')), 200), ''))
  on conflict (reference) do nothing returning id into _new;
  if _new is null then return false; end if;
  update public.fundraisers set raised_kes = raised_kes + _amount,
    donors_count = donors_count + (case when exists (select 1 from public.fundraiser_donations x where x.fundraiser_id = _fundraiser and x.donor_id = _donor and x.id <> _new) then 0 else 1 end)
  where id = _fundraiser;
  return true;
end $$;

revoke all on function public.fundraiser_block_reason(uuid), public.record_fundraiser_donation(text, uuid, uuid, numeric, boolean, text) from public, anon, authenticated;
grant execute on function public.record_fundraiser_donation(text, uuid, uuid, numeric, boolean, text) to service_role;
revoke all on function public.my_fundraiser_eligibility(), public.create_fundraiser(text, text, numeric, integer), public.update_fundraiser(uuid, text, text, numeric),
  public.end_fundraiser(uuid), public.admin_set_fundraiser_status(uuid, text), public.fundraiser_donors(uuid, integer) from public, anon;
grant execute on function public.my_fundraiser_eligibility(), public.create_fundraiser(text, text, numeric, integer), public.update_fundraiser(uuid, text, text, numeric),
  public.end_fundraiser(uuid), public.admin_set_fundraiser_status(uuid, text), public.fundraiser_donors(uuid, integer) to authenticated;
