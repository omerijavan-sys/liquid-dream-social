import { isPlayBuild, PLAY_UNAVAILABLE } from "@/utils/playStore";
import { supabase } from "@/integrations/supabase/client";

export type CheckoutBody = {
  payment_type: "tip" | "subscription" | "topup" | "group_verify" | "premium" | "gift" | "fundraiser";
  amount_kes?: number;
  creator_id?: string;
  track_id?: string;
  tier?: string;
  method?: "mpesa" | "card";
  add_card?: boolean;
  stream_id?: string;
  fundraiser_id?: string;
  anonymous?: boolean;
  message?: string;
  gift?: string;
  /** Premium for accounts linked to yours (one month each). */
  for_ids?: string[];
};

/** Error text from a failed edge function call. */
export const functionError = async (data: unknown, error: unknown, fallback: string) => {
  let msg = (data as { error?: string } | null)?.error;
  if (!msg && error) { try { msg = (await (error as { context?: Response }).context?.json())?.error; } catch { /* ignore */ } }
  return msg || fallback;
};

/** Waits until the payment's receipt is recorded (asks the server to check with Paystack if the webhook is slow). */
export async function pollLedger(reference: string, tries = 20): Promise<boolean> {
  for (let i = 0; i < tries; i++) {
    const { data } = await supabase.from("transactions" as never).select("reference").eq("reference", reference).maybeSingle();
    if (data) return true;
    if (i === 3 || i === 8 || i === 14) await supabase.functions.invoke("paystack-webhook", { body: { reference } });
    await new Promise((r) => setTimeout(r, 2000));
  }
  return false;
}

/**
 * Opens Paystack's checkout for a payment started on the server, and resolves once it is paid and recorded.
 * Falls back to Paystack's hosted page when the in-app popup can't load.
 */
export async function paystackCheckout(body: CheckoutBody): Promise<void> {
  if (isPlayBuild()) throw new Error(PLAY_UNAVAILABLE);
  const { data, error } = await supabase.functions.invoke("initialize-paystack-payment", {
    body: { ...body, callback_url: `${window.location.origin}/wallet` },
  });
  if (error || !data?.access_code) throw new Error(await functionError(data, error, "Couldn't start the payment"));
  const reference: string = data.reference;
  let PaystackPop: (new () => { resumeTransaction: (code: string, cb: Record<string, unknown>) => void }) | null = null;
  try { PaystackPop = (await import("@paystack/inline-js")).default as never; } catch { PaystackPop = null; }
  if (!PaystackPop) {
    try { localStorage.setItem("primegram:payReturn", JSON.stringify({ ref: reference, mode: body.payment_type, path: window.location.pathname + window.location.search, at: Date.now() })); } catch { /* ignore */ }
    window.location.assign(data.authorization_url);
    await new Promise(() => undefined);
    return;
  }
  const Pop = PaystackPop;
  await new Promise<void>((resolve, reject) => {
    new Pop().resumeTransaction(data.access_code, {
      onSuccess: () => resolve(),
      onCancel: () => reject(new Error("Payment cancelled")),
      onError: (e: { message?: string }) => reject(new Error(e?.message || "Payment failed")),
    });
  });
  const ok = await pollLedger(reference);
  if (!ok) throw new Error("Payment received but not confirmed yet. It will appear shortly.");
}

/** Calls the billing function (saved cards, auto-renewal). */
export async function billing(action: "subscribe_saved_card" | "cancel" | "remove_card" | "set_default", args: Record<string, unknown> = {}) {
  const { data, error } = await supabase.functions.invoke("billing", { body: { action, ...args } });
  if (error || data?.error) throw new Error(await functionError(data, error, "Something went wrong"));
  return data;
}
