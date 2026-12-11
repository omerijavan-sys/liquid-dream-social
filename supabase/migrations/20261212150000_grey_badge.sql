-- Admin-granted Premium comes with the tier's badge: blue (Standard), grey (Pro), gold (Max), black (Ultra).
alter table public.profiles drop constraint if exists profiles_badge_check;
alter table public.profiles add constraint profiles_badge_check
  check (badge is null or badge in ('blue', 'grey', 'gold', 'black', 'all_access'));

create or replace function public.premium_level_of(_uid uuid)
returns integer language sql stable security definer set search_path to 'public' as $$
  select greatest(
    case when public.has_role(_uid, 'admin') then 4 else 0 end,
    coalesce((select case when p.premium_until > now() then public.premium_level(p.premium_tier) else 0 end
              + 0 from public.profiles p where p.user_id = _uid), 0),
    coalesce((select case p.badge when 'blue' then 1 when 'grey' then 2 when 'gold' then 3 when 'black' then 4 when 'all_access' then 4 else 0 end
              from public.profiles p where p.user_id = _uid), 0),
    coalesce((select 4 from public.profiles p where p.user_id = _uid and p.is_official), 0)
  )
$$;
