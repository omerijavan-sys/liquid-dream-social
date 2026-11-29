-- These helpers take a user id as a parameter and trust it. They are only meant to be called from other
-- SECURITY DEFINER functions/triggers (which run as the owner), never directly by app users through the API.
revoke execute on function public._wallet_spend(uuid, numeric, text) from public, anon, authenticated;
revoke execute on function public.notify_push(uuid, text, text, text) from public, anon, authenticated;
revoke execute on function public.grant_referral_perks(uuid, integer) from public, anon, authenticated;
revoke execute on function public._apply_referral(uuid, text, interval) from public, anon, authenticated;
revoke execute on function public.wallet_balance(uuid) from public, anon, authenticated;
