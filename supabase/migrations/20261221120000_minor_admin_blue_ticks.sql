-- Minor admins can give or remove the blue tick (profiles.is_verified), and no other badge or plan.
-- Full admins keep every grant. The tick only changes through admin_set_blue_tick below:
-- protect_profile_badges still strips every badge column for non-admins, except is_verified while
-- that function has switched on a transaction-local flag. A client request can't set that flag itself.

create or replace function public.protect_profile_badges()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    new.is_official := old.is_official;
    if coalesce(current_setting('primegram.blue_tick_grant', true), '') <> 'on' then
      new.is_verified := old.is_verified;
    end if;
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

-- Give (_on = true) or remove (_on = false) someone's blue tick.
-- Admins: anyone. Minor admins: anyone except staff (admins and minor admins), themselves included.
create or replace function public.admin_set_blue_tick(_user uuid, _on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare _me uuid := auth.uid();
begin
  if _me is null or not public.is_staff_user(_me) then raise exception 'Admins only'; end if;
  if not public.has_role(_me, 'admin') then
    if _user = _me then raise exception 'You cannot change your own tick'; end if;
    if public.is_staff_user(_user) then raise exception 'Minor admins cannot change ticks on admin accounts'; end if;
  end if;
  if not exists (select 1 from public.profiles where user_id = _user) then raise exception 'No such user'; end if;

  perform set_config('primegram.blue_tick_grant', 'on', true);
  update public.profiles set is_verified = _on where user_id = _user;
  perform set_config('primegram.blue_tick_grant', 'off', true);

  begin
    insert into public.security_audit_log (user_id, category, event, details)
      values (_me, 'admin', case when _on then 'blue_tick_granted' else 'blue_tick_removed' end, jsonb_build_object('target', _user));
  exception when others then null; -- never block the change because of the audit row
  end;
end $$;
revoke all on function public.admin_set_blue_tick(uuid, boolean) from public, anon;
grant execute on function public.admin_set_blue_tick(uuid, boolean) to authenticated;
