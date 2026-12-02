import { supabase } from "@/integrations/supabase/client";

/** Free phone verification: the person sends a code to Primegram's WhatsApp number (no paid OTP text is ever sent). */
export type WaStart = { id: string; nonce: string; code: string; link: string };

const call = async (body: Record<string, unknown>) => {
  const { data, error } = await supabase.functions.invoke("wa-verify", { body });
  if (error) {
    // functions.invoke hides the JSON body of non-2xx replies in error.context
    let status = 0, msg = error.message;
    try { const r = (error as unknown as { context?: Response }).context; if (r) { status = r.status; msg = (await r.json())?.error ?? msg; } } catch { /* keep message */ }
    return { data: null as null, status, msg };
  }
  return { data: data as Record<string, unknown>, status: 200, msg: "" };
};

const newNonce = () => Array.from(crypto.getRandomValues(new Uint8Array(24))).map((b) => b.toString(16).padStart(2, "0")).join("");

/** Returns the WhatsApp link to open, "unavailable" when WhatsApp isn't set up (use the normal SMS flow), or throws a readable message. */
export async function startWhatsAppVerify(phone: string): Promise<WaStart | "unavailable"> {
  const nonce = newNonce();
  const r = await call({ action: "start", phone, nonce });
  if (r.status === 503) return "unavailable";
  if (!r.data) throw new Error(r.msg || "Could not start WhatsApp verification");
  return { id: String(r.data.id), nonce, code: String(r.data.code), link: String(r.data.link) };
}

export async function checkWhatsAppVerify(w: WaStart): Promise<"pending" | "verified" | "expired" | "used"> {
  const r = await call({ action: "check", id: w.id, nonce: w.nonce });
  return (r.data?.status as "pending" | "verified" | "expired" | "used") ?? "pending";
}

/** Creates the confirmed account; the caller then signs in with the phone number and the same password. */
export async function completeWhatsAppSignup(w: WaStart, password: string, meta: Record<string, unknown>) {
  const r = await call({ action: "complete", id: w.id, nonce: w.nonce, password, meta });
  if (!r.data) throw new Error(r.msg || "Could not finish sign-up");
}
