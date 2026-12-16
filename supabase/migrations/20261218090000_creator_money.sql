-- Creator tools, batch 1:
--  1. creator_earnings(): one summary of what a creator earned, by day and by kind, including anonymous fundraiser
--     donations (which are kept off the receipts that name the organizer).
--  2. Verification requests: a creator applies with an ID document (private bucket); only admins can decide.
--  3. Subscriber-only posts and reels: only the creator and people with an active subscription can read them.

-- ================================================================== 1. earnings
create or replace function public.creator_earnings(_days integer default 30)
returns table (day date, kind text, gross_kes numeric, net_kes numeric, fee_kes numeric, n integer)
language sql stable security definer set search_path = public as $$
  with win as (select now() - make_interval(days => least(greatest(coalesce(_days, 30), 1), 365)) as since),
  mine as (
    select t.created_at::date as d, t.payment_type as k, t.gross_kes as g, t.creator_net_kes as nt, t.platform_fee_kes as f
    from public.transactions t, win
    where t.creator_id = auth.uid() and t.status = 'success' and t.payment_type not in ('topup', 'premium', 'group_verify')
      and t.created_at >= win.since
    union all
    -- Anonymous fundraiser donations have no creator on their receipt, so they are counted from the fundraiser itself.
    select d.created_at::date, 'fundraiser', d.amount_kes,
           d.amount_kes - round(d.amount_kes * 0.1, 2), round(d.amount_kes * 0.1, 2)
    from public.fundraiser_donations d join public.fundraisers fr on fr.id = d.fundraiser_id, win
    where fr.organizer_id = auth.uid() and d.anonymous and d.created_at >= win.since
    union all
    select w.created_at::date, 'wallet_tip', w.amount, w.amount, 0
    from public.wallet_transactions w, win
    where w.user_id = auth.uid() and w.type = 'receive' and w.created_at >= win.since
  )
  select d, k, sum(g), sum(nt), sum(f), count(*)::int from mine group by d, k order by d, k
$$;
revoke all on function public.creator_earnings(integer) from public, anon;
grant execute on function public.creator_earnings(integer) to authenticated;

-- ================================================================== 2. verification requests
create table if not exists public.verification_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('creator', 'public_figure', 'business', 'journalist', 'other')),
  full_name text not null check (char_length(full_name) between 2 and 100),
  document_path text,
  links text[] not null default '{}' check (cardinality(links) <= 5),
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reason text check (reason is null or char_length(reason) <= 300),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create unique index if not exists verification_one_pending on public.verification_requests (user_id) where status = 'pending';
create index if not exists verification_status on public.verification_requests (status, created_at);

alter table public.verification_requests enable row level security;
revoke all on public.verification_requests from anon, authenticated;
grant select on public.verification_requests to authenticated;
drop policy if exists "Verification: own or admin" on public.verification_requests;
create policy "Verification: own or admin" on public.verification_requests for select to authenticated
  using (user_id = auth.uid() or public.has_role(auth.uid(), 'admin'));
-- No insert/update/delete policies: requests are made and decided only through the functions below.

alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'follow','like','comment','mention','message','reel_like','follow_request','follow_accept',
  'collab','collab_accept','sticker','map_share','blend_invite','blend_accept','verification'
]));

-- Private bucket for the ID documents: the owner uploads into their own folder, only the owner and admins can read.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('verification-docs', 'verification-docs', false, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "verification docs: upload own" on storage.objects;
create policy "verification docs: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'verification-docs' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "verification docs: read own or admin" on storage.objects;
create policy "verification docs: read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'verification-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(), 'admin')));
drop policy if exists "verification docs: delete own or admin" on storage.objects;
create policy "verification docs: delete own or admin" on storage.objects for delete to authenticated
  using (bucket_id = 'verification-docs' and ((storage.foldername(name))[1] = auth.uid()::text or public.has_role(auth.uid(), 'admin')));

-- Why the caller can't apply, or null when they can.
create or replace function public.my_verification_block() returns text
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); p record;
begin
  if me is null then return 'Sign in first'; end if;
  select is_verified, is_official, email_verified, phone_verified into p from public.profiles where user_id = me;
  if not found then return 'Finish setting up your profile first'; end if;
  if coalesce(p.is_verified, false) or coalesce(p.is_official, false) then return 'Your account is already verified'; end if;
  if not public._is_adult(me) then return 'Verification is for accounts 18 or older. Add your date of birth in Settings if you haven''t'; end if;
  if not (coalesce(p.email_verified, false) or coalesce(p.phone_verified, false)) then return 'Verify your email or phone number first'; end if;
  if exists (select 1 from public.verification_requests where user_id = me and status = 'pending') then return 'Your request is being reviewed'; end if;
  if (select count(*) from public.verification_requests where user_id = me and status = 'rejected') >= 2 then
    return 'You''ve used both attempts. Contact support if you think this is a mistake';
  end if;
  return null;
end $$;
revoke all on function public.my_verification_block() from public, anon;
grant execute on function public.my_verification_block() to authenticated;

create or replace function public.submit_verification_request(_category text, _full_name text, _document_path text, _links text[], _note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); why text; l text; rid uuid; nm text := btrim(coalesce(_full_name, ''));
begin
  if me is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  why := public.my_verification_block();
  if why is not null then raise exception '%', why using errcode = '42501'; end if;
  if _category is null or _category not in ('creator', 'public_figure', 'business', 'journalist', 'other') then raise exception 'Pick a category' using errcode = '22023'; end if;
  if char_length(nm) < 2 or char_length(nm) > 100 then raise exception 'Enter your full name' using errcode = '22023'; end if;
  if _document_path is null or split_part(_document_path, '/', 1) <> me::text or char_length(_document_path) > 200 then
    raise exception 'Upload an ID document first' using errcode = '22023';
  end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'verification-docs' and o.name = _document_path) then
    raise exception 'Upload an ID document first' using errcode = '22023';
  end if;
  if cardinality(coalesce(_links, '{}')) > 5 then raise exception 'Add up to 5 links' using errcode = '22023'; end if;
  foreach l in array coalesce(_links, '{}') loop
    if l is null or l !~ '^https://[^\s]{4,190}$' then raise exception 'Links must start with https://' using errcode = '22023'; end if;
  end loop;
  if _note is not null and char_length(_note) > 500 then raise exception 'Keep the note under 500 characters' using errcode = '22023'; end if;
  insert into public.verification_requests (user_id, category, full_name, document_path, links, note)
  values (me, _category, nm, _document_path, coalesce(_links, '{}'), nullif(btrim(coalesce(_note, '')), ''))
  returning id into rid;
  return rid;
end $$;
revoke all on function public.submit_verification_request(text, text, text, text[], text) from public, anon;
grant execute on function public.submit_verification_request(text, text, text, text[], text) to authenticated;

-- Admins only (not minor admins). Returns the document path so the admin app can delete the file straight away.
create or replace function public.review_verification(_id uuid, _approve boolean, _reason text) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r public.verification_requests; why text := nullif(btrim(coalesce(_reason, '')), '');
begin
  if me is null or not public.has_role(me, 'admin') then raise exception 'Admins only' using errcode = '42501'; end if;
  select * into r from public.verification_requests where id = _id and status = 'pending' for update;
  if not found then raise exception 'This request was already decided' using errcode = '22023'; end if;
  if not _approve and (why is null or char_length(why) < 3) then raise exception 'Tell the person why' using errcode = '22023'; end if;
  if why is not null and char_length(why) > 300 then why := left(why, 300); end if;
  update public.verification_requests
     set status = case when _approve then 'approved' else 'rejected' end, reason = why, reviewed_by = me, reviewed_at = now(), document_path = null
   where id = _id;
  if _approve then update public.profiles set is_verified = true where user_id = r.user_id; end if;
  begin
    insert into public.notifications (user_id, actor_id, type, ref_id, body)
    values (r.user_id, me, 'verification', _id, case when _approve then 'Your verification request was approved. You''re verified!'
      else 'Your verification request wasn''t approved' || coalesce(': ' || why, '.') end);
  exception when others then null;
  end;
  return r.document_path;
end $$;
revoke all on function public.review_verification(uuid, boolean, text) from public, anon;
grant execute on function public.review_verification(uuid, boolean, text) to authenticated;

-- ================================================================== 3. subscriber-only content
create or replace function public.is_active_subscriber(_creator uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.subscriptions s
    where s.subscriber_id = auth.uid() and s.creator_id = _creator and s.status = 'active' and s.expires_at > now()
  )
$$;
revoke all on function public.is_active_subscriber(uuid) from public, anon;
grant execute on function public.is_active_subscriber(uuid) to authenticated;

alter table public.posts drop constraint if exists posts_visibility_check;
alter table public.posts add constraint posts_visibility_check check (visibility = any (array['public', 'followers', 'close_friends', 'subscribers']));
alter table public.reels drop constraint if exists reels_visibility_check;
alter table public.reels add constraint reels_visibility_check check (visibility = any (array['public', 'followers', 'subscribers']));

-- Only a creator who has set a subscription price and has payouts can post for subscribers, and stories can't be.
create or replace function public._subscriber_content_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.visibility = 'subscribers' and (tg_op = 'INSERT' or old.visibility is distinct from 'subscribers') then
    if tg_table_name = 'posts' and to_jsonb(new) ->> 'media_type' = 'story' then raise exception 'Stories can''t be subscriber-only' using errcode = '22023'; end if;
    if not exists (select 1 from public.creator_profiles cp where cp.user_id = new.user_id and cp.monthly_price > 0)
       or not exists (select 1 from public.creator_payout_accounts a where a.user_id = new.user_id and a.active and a.paystack_subaccount_code is not null) then
      raise exception 'Set a subscription price and payouts before posting for subscribers' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
revoke all on function public._subscriber_content_guard() from public, anon, authenticated;
drop trigger if exists posts_subscriber_guard on public.posts;
create trigger posts_subscriber_guard before insert or update of visibility on public.posts for each row execute function public._subscriber_content_guard();
drop trigger if exists reels_subscriber_guard on public.reels;
create trigger reels_subscriber_guard before insert or update of visibility on public.reels for each row execute function public._subscriber_content_guard();

-- The existing policies already let owners read their own rows. These add active subscribers. The restrictive policies
-- (archive, scheduled, private account) still apply on top.
drop policy if exists "Subscribers: read subscriber posts" on public.posts;
create policy "Subscribers: read subscriber posts" on public.posts for select to authenticated
  using (visibility = 'subscribers' and media_type is distinct from 'story' and public.is_active_subscriber(user_id));
drop policy if exists "Subscribers: read subscriber reels" on public.reels;
create policy "Subscribers: read subscriber reels" on public.reels for select to authenticated
  using (visibility = 'subscribers' and public.is_active_subscriber(user_id));

-- How many subscriber-only items a creator has, so a profile can say "12 posts for subscribers" to people who can't see them.
create or replace function public.subscriber_content_count(_creator uuid) returns integer
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.posts p where p.user_id = _creator and p.visibility = 'subscribers' and p.archived_at is null and p.created_at <= now())::int
       + (select count(*) from public.reels r where r.user_id = _creator and r.visibility = 'subscribers' and r.created_at <= now())::int
$$;
revoke all on function public.subscriber_content_count(uuid) from public, anon;
grant execute on function public.subscriber_content_count(uuid) to authenticated;
