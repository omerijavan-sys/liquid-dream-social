-- Creator subscriptions: a profile must meet the bar before it can turn fan subscriptions on.
--   500 followers, an account at least 30 days old, 10 posts or reels, a verified email or phone,
--   a date of birth showing 18 or older, and no active ban.
-- The check runs on turning subscriptions on (insert into creator_profiles), from the app and from creator_set_price.
-- Changing the price of a plan that is already on stays allowed. Turning it off and on again checks again.
-- The server itself (service role, migrations, admin SQL) is not checked: auth.uid() is null there.
-- Profiles that have subscriptions on today without meeting the bar are turned off at the end of this file.

create or replace function public._creator_eligibility(_uid uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  n_followers integer; age_days integer; n_posts integer; contact boolean; adult boolean; banned boolean;
begin
  if _uid is null then return null; end if;
  select count(*)::int into n_followers from public.follows f where f.following_id = _uid;
  select greatest(0, floor(extract(epoch from (now() - u.created_at)) / 86400))::int into age_days from auth.users u where u.id = _uid;
  -- Posts (not stories, not archived, not scheduled) plus reels that aren't copies of a video post or trial reels.
  select (select count(*) from public.posts p
           where p.user_id = _uid and p.media_type is distinct from 'story' and p.archived_at is null and p.created_at <= now())::int
       + (select count(*) from public.reels r
           where r.user_id = _uid and r.source_post_id is null and coalesce(r.is_trial, false) = false and r.created_at <= now())::int
    into n_posts;
  select coalesce(p.email_verified, false) or coalesce(p.phone_verified, false) into contact from public.profiles p where p.user_id = _uid;
  adult := public._is_adult(_uid);
  banned := exists (select 1 from public.user_bans b where b.user_id = _uid and (b.expires_at is null or b.expires_at > now()));
  return jsonb_build_object(
    'followers', jsonb_build_object('have', coalesce(n_followers, 0), 'need', 500),
    'account_days', jsonb_build_object('have', coalesce(age_days, 0), 'need', 30),
    'posts', jsonb_build_object('have', coalesce(n_posts, 0), 'need', 10),
    'verified_contact', coalesce(contact, false),
    'adult', coalesce(adult, false),
    'not_banned', not banned,
    'eligible', coalesce(n_followers, 0) >= 500 and coalesce(age_days, 0) >= 30 and coalesce(n_posts, 0) >= 10
                and coalesce(contact, false) and coalesce(adult, false) and not banned
  );
end $$;
revoke all on function public._creator_eligibility(uuid) from public, anon, authenticated;

-- The caller's own progress, for the creator screens.
create or replace function public.creator_eligibility() returns jsonb
language sql stable security definer set search_path = public as $$
  select public._creator_eligibility(auth.uid())
$$;
revoke all on function public.creator_eligibility() from public, anon;
grant execute on function public.creator_eligibility() to authenticated;

create or replace function public._creator_profiles_eligibility_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare e jsonb;
begin
  if auth.uid() is null then return new; end if;
  -- An upsert on a plan that is already on fires this insert trigger before it turns into an update: let it through.
  if exists (select 1 from public.creator_profiles cp where cp.user_id = new.user_id) then return new; end if;
  e := public._creator_eligibility(new.user_id);
  if e is null or not coalesce((e ->> 'eligible')::boolean, false) then
    raise exception 'You can turn on subscriptions once you have 500 followers, a 30-day-old account, 10 posts, a verified email or phone, are 18 or older and have no ban'
      using errcode = '42501';
  end if;
  return new;
end $$;
revoke all on function public._creator_profiles_eligibility_guard() from public, anon, authenticated;

drop trigger if exists creator_profiles_eligibility on public.creator_profiles;
create trigger creator_profiles_eligibility before insert on public.creator_profiles
  for each row execute function public._creator_profiles_eligibility_guard();

-- Turn off subscriptions for profiles below the bar that have no subscriber who is still paid up.
-- (On Dec 23 that was all 4 profiles with subscriptions on; none had ever had a subscriber.)
delete from public.creator_profiles cp
 where not coalesce((public._creator_eligibility(cp.user_id) ->> 'eligible')::boolean, false)
   and not exists (select 1 from public.creator_subscriptions s
                    where s.creator_id = cp.user_id and s.status = 'active' and s.expires_at > now())
   and not exists (select 1 from public.subscriptions s
                    where s.creator_id = cp.user_id and s.status = 'active' and s.expires_at > now());
