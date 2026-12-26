import { supabase } from "@/integrations/supabase/client";

/**
 * Prime Pay (Aurora Empire's KES wallet) lives at https://auroraprime.co.ke/primepay.
 * Primegram is on another site, so we hand the person's session over in the #fragment
 * (never sent to any server), exactly like the XORA hand-off.
 */
export const PRIME_PAY_URL = (import.meta.env.VITE_PRIME_PAY_URL ?? "https://auroraprime.co.ke/primepay").replace(/\/$/, "");

export async function openPrimePay(path = "/") {
  const dest = path.startsWith("/") ? path : `/${path}`;
  const { data } = await supabase.auth.getSession();
  const s = data.session;
  const url = s
    ? `${PRIME_PAY_URL}/auth/handoff?to=${encodeURIComponent(dest)}#access_token=${encodeURIComponent(s.access_token)}&refresh_token=${encodeURIComponent(s.refresh_token)}`
    : `${PRIME_PAY_URL}/login?next=${encodeURIComponent(dest)}`;
  window.location.href = url;
}

/** Tip a creator in KES through Prime Pay (preset 20 / 50 / 100 / 500 or any amount). */
export function tipWithPrimePay(username: string) {
  return openPrimePay(`/tip/${encodeURIComponent(username)}?app=primegram&back=${encodeURIComponent(window.location.href)}`);
}

/** Subscribe to a creator from the Prime Pay wallet, at the creator's own monthly price (by account id). */
export function subscribeWithPrimePay(creatorId: string) {
  return openPrimePay(`/subscribe/${encodeURIComponent(creatorId)}?app=primegram&back=${encodeURIComponent(window.location.href)}`);
}
