/** Google Play subscriptions in the Play copy. The phone only buys; the play-billing function unlocks. */
import { Capacitor, registerPlugin } from "@capacitor/core";
import { supabase } from "@/integrations/supabase/client";
import type { TierId } from "@/lib/premium";

export type PlayProduct = { id: string; price: string; period: string };
export type PlayPurchase = { token: string; pending: boolean };
type Billing = {
  products(o: { ids: string[] }): Promise<{ products: PlayProduct[] }>;
  buy(o: { id: string; accountId: string; replaceToken?: string }): Promise<{ cancelled?: boolean; purchases?: PlayPurchase[] }>;
  owned(): Promise<{ purchases: PlayPurchase[] }>;
};
export const PlayBilling = registerPlugin<Billing>("PlayBilling");

export const productId = (tier: TierId) => `premium_${tier}`;
export const MANAGE_URL = "https://play.google.com/store/account/subscriptions?package=com.primegram.app";
export const billingAvailable = () => Capacitor.isPluginAvailable("PlayBilling");
/** "P1M" → "a month". */
export const periodWords = (period: string) => ({ P1W: "a week", P1M: "a month", P3M: "every 3 months", P6M: "every 6 months", P1Y: "a year" })[period] ?? "each billing period";

export const verifyPurchase = async (token: string): Promise<boolean> => {
  const { data, error } = await supabase.functions.invoke("play-billing", { body: { action: "verify", app: "primegram", purchaseToken: token } });
  if (error) {
    const answer = await (error.context as Response | undefined)?.json?.().catch(() => null);
    throw new Error(answer?.error ?? "Couldn't check the purchase. Try again.");
  }
  return !!data?.entitled;
};

/** Sends everything this Google account owns to the server. Returns how many of them unlocked a plan. */
export const restorePurchases = async (): Promise<number> => {
  const { purchases } = await PlayBilling.owned();
  let unlocked = 0;
  let problem: unknown;
  for (const p of purchases.filter(x => !x.pending)) {
    try { if (await verifyPurchase(p.token)) unlocked++; } catch (e) { problem = e; }
  }
  if (!unlocked && problem) throw problem;
  return unlocked;
};
