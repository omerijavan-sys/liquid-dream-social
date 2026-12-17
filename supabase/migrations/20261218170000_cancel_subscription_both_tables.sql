-- Fix: cancelling a creator subscription only updated the old creator_subscriptions table. Access to subscriber-only
-- content is decided by the subscriptions table (which the payment webhook also fills), so a cancelled subscriber kept
-- access. Cancelling now ends both, immediately, and says so when there was nothing to cancel.
create or replace function public.creator_cancel_subscription(_creator_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  _subscriber uuid := auth.uid();
  a int; b int;
begin
  if _subscriber is null then raise exception 'Authentication required'; end if;
  update public.creator_subscriptions
     set status = 'canceled', canceled_at = now()
   where subscriber_id = _subscriber and creator_id = _creator_id and status = 'active' and expires_at > now();
  get diagnostics a = row_count;
  update public.subscriptions
     set status = 'canceled', expires_at = now()
   where subscriber_id = _subscriber and creator_id = _creator_id and status = 'active' and expires_at > now();
  get diagnostics b = row_count;
  if a = 0 and b = 0 then raise exception 'No active subscription to cancel'; end if;
end;
$$;
revoke all on function public.creator_cancel_subscription(uuid) from public, anon;
grant execute on function public.creator_cancel_subscription(uuid) to authenticated;
