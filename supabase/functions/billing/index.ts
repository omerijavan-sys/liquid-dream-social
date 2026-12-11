import { cors, json, serviceClient, caller, paystack, ensurePlan, ensureCustomer } from "../_shared/paystack.ts";

/**
 * Saved cards and Premium auto-renewal.
 *   subscribe_saved_card { tier, card_id }  start a monthly plan on a card you already saved (Paystack charges it now)
 *   cancel                                   stop auto-renewal; Premium stays until the paid month ends
 *   remove_card { card_id }                  forget a saved card (also at Paystack)
 *   set_default { card_id }
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const me = await caller(req);
    if (!me) return json({ error: "Unauthorized" }, 401);
    const body = await req.json().catch(() => ({}));
    const action = String(body.action ?? "");
    const admin = serviceClient();

    const card = async () => {
      const { data } = await admin.from("payment_cards").select("id, authorization_code, last4").eq("id", String(body.card_id ?? "")).eq("user_id", me.id).maybeSingle();
      if (!data) throw Object.assign(new Error("Card not found"), { status: 404 });
      return data as { id: string; authorization_code: string; last4: string | null };
    };

    if (action === "subscribe_saved_card") {
      const tier = String(body.tier ?? "");
      const c = await card();
      const { planCode } = await ensurePlan(admin, tier);
      const customer = await ensureCustomer(admin, me.id, me.email);
      // Paystack charges the card straight away; the webhook then unlocks the plan and records the receipt.
      await paystack("/subscription", { body: { customer, plan: planCode, authorization: c.authorization_code } });
      return json({ ok: true });
    }

    if (action === "cancel") {
      const { data: b } = await admin.from("premium_billing").select("subscription_code, email_token, status").eq("user_id", me.id).maybeSingle();
      if (!b?.subscription_code || b.status === "cancelled") return json({ ok: true });
      await paystack("/subscription/disable", { body: { code: b.subscription_code, token: b.email_token } });
      await admin.from("premium_billing").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("user_id", me.id);
      return json({ ok: true });
    }

    if (action === "remove_card") {
      const c = await card();
      await paystack("/customer/deactivate_authorization", { body: { authorization_code: c.authorization_code } }).catch((e) => console.error("deactivate", e));
      await admin.from("payment_cards").delete().eq("id", c.id).eq("user_id", me.id);
      return json({ ok: true });
    }

    if (action === "set_default") {
      const c = await card();
      await admin.from("payment_cards").update({ is_default: false }).eq("user_id", me.id);
      await admin.from("payment_cards").update({ is_default: true }).eq("id", c.id);
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    console.error("billing", e);
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, (e as { status?: number }).status ?? 500);
  }
});
