import {
  cors, json, serviceClient, caller, paystack, PLAN_LABEL,
  TIP_MIN_KES, TIP_PLATFORM_RATE, SUBSCRIPTION_PLATFORM_RATE, GIFT_AMOUNTS, GIFT_PLATFORM_RATE,
} from "../_shared/paystack.ts";

const enc = new TextEncoder();
const UUID = /^[0-9a-f-]{36}$/i;

async function hmacSha512Hex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
  return [...sig].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

// deno-lint-ignore no-explicit-any
type Admin = any;

/** Who a Paystack customer is in Primegram (set when they first paid). */
async function userForCustomer(admin: Admin, customer: { customer_code?: string } | undefined): Promise<string | null> {
  if (!customer?.customer_code) return null;
  const { data } = await admin.from("billing_customers").select("user_id").eq("customer_code", customer.customer_code).maybeSingle();
  return data?.user_id ?? null;
}

/** Remember the customer, and a reusable card so it can be shown in Payment methods and used for renewals. */
// deno-lint-ignore no-explicit-any
async function rememberCard(admin: Admin, userId: string, data: any) {
  const c = data.customer;
  if (c?.customer_code) {
    await admin.from("billing_customers").upsert({ user_id: userId, customer_code: c.customer_code, email: c.email ?? null, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  }
  const a = data.authorization;
  if (data.channel !== "card" || !a?.reusable || !a.authorization_code) return;
  const { count } = await admin.from("payment_cards").select("id", { count: "exact", head: true }).eq("user_id", userId);
  await admin.from("payment_cards").upsert({
    user_id: userId, authorization_code: a.authorization_code, signature: a.signature ?? a.authorization_code,
    brand: a.card_type ?? a.brand ?? null, last4: a.last4 ?? null, exp_month: a.exp_month ?? null, exp_year: a.exp_year ?? null,
    bank: a.bank ?? null, is_default: !count,
  }, { onConflict: "user_id,signature" });
}

const planCodeOf = (plan: unknown): string | null =>
  typeof plan === "string" ? (plan || null) : (plan as { plan_code?: string } | null)?.plan_code ?? null;

// deno-lint-ignore no-explicit-any
async function processCharge(admin: Admin, data: any): Promise<{ ok: boolean; duplicate: boolean }> {
  const reference = String(data.reference ?? "");
  const meta = data.metadata && typeof data.metadata === "object" ? data.metadata : {};
  if (!reference || data.currency !== "KES") return { ok: false, duplicate: false };
  const gross = Math.round(Number(data.amount)) / 100;
  const paystackFee = Math.round(Number(data.fees ?? 0)) / 100;

  // Monthly Premium renewals (and subscriptions started from a saved card) are created by Paystack, so they have
  // Paystack's own reference and no metadata: recognise them by their plan.
  const planCode = planCodeOf(data.plan);
  let type = String(meta.payment_type ?? "");
  let tier: string | null = (meta.tier as string) ?? null;
  let buyerId = String(meta.buyer_id ?? "");
  if (planCode) {
    const { data: plan } = await admin.from("premium_plans").select("tier, price_kes").eq("paystack_plan_code", planCode).maybeSingle();
    if (!plan) { console.error("unknown plan", planCode, reference); return { ok: false, duplicate: false }; }
    type = "premium"; tier = plan.tier;
    if (!UUID.test(buyerId)) buyerId = (await userForCustomer(admin, data.customer)) ?? "";
  } else if (!/^pg_[0-9a-f]{32}$/.test(reference)) {
    // Every other payment is started by initialize-paystack-payment and carries a pg_ reference.
    console.error("unknown payment reference", reference); return { ok: false, duplicate: false };
  }
  if (!["tip", "subscription", "topup", "group_verify", "premium", "gift", "fundraiser"].includes(type)) return { ok: false, duplicate: false };
  if (!UUID.test(buyerId)) { console.error("missing buyer", reference); return { ok: false, duplicate: false }; }
  if (!planCode && Math.abs(gross - Number(meta.amount_kes)) > 0.01) { console.error("amount mismatch", reference); return { ok: false, duplicate: false }; }
  if (type === "group_verify" && gross !== 100) { console.error("wrong group verify amount", reference); return { ok: false, duplicate: false }; }
  if (gross < 10 || gross > 150000) { console.error("amount out of range", reference); return { ok: false, duplicate: false }; }

  const creatorId = type === "tip" || type === "subscription" || type === "gift" || type === "fundraiser" ? ((meta.creator_id as string | null) || null) : null;
  if (type === "subscription") {
    if (!creatorId) return { ok: false, duplicate: false };
    const { data: cp } = await admin.from("creator_profiles").select("monthly_price").eq("user_id", creatorId).maybeSingle();
    if (!cp?.monthly_price || gross + 0.01 < Number(cp.monthly_price)) { console.error("subscription paid below price", reference); return { ok: false, duplicate: false }; }
  }
  if (type === "tip" && (!creatorId || gross < TIP_MIN_KES)) { console.error("bad tip", reference); return { ok: false, duplicate: false }; }
  const fundraiserId = String(meta.fundraiser_id ?? "");
  if (type === "fundraiser" && (!creatorId || !UUID.test(fundraiserId) || gross < 50)) { console.error("bad fundraiser donation", reference); return { ok: false, duplicate: false }; }
  if (type === "gift" && (!creatorId || !GIFT_AMOUNTS.includes(gross))) { console.error("bad gift", reference); return { ok: false, duplicate: false }; }
  if (type === "premium") {
    const { data: plan } = await admin.from("premium_plans").select("price_kes").eq("tier", tier ?? "").maybeSingle();
    const seats = !planCode && Array.isArray(meta.for_ids) && meta.for_ids.length ? meta.for_ids.length : 1;
    if (!plan || gross + 0.01 < Number(plan.price_kes) * seats) { console.error("premium paid below price", reference); return { ok: false, duplicate: false }; }
  }

  let platformFee = 0, creatorNet = 0;
  if (type === "group_verify" || type === "premium") platformFee = gross;
  else if (type === "tip" || type === "fundraiser") {
    // Flat 10% to Primegram; Primegram bears Paystack's fee (bearer=account), so the creator keeps exactly 90%.
    platformFee = Math.round(gross * TIP_PLATFORM_RATE * 100) / 100;
    creatorNet = Math.round((gross - platformFee) * 100) / 100;
  } else if (type === "gift") {
    // 5% (0% for founding creators), set when the payment started; Primegram bears Paystack's fee.
    platformFee = Math.min(Math.max(Number(meta.platform_fee_kes) || 0, 0), Math.round(gross * GIFT_PLATFORM_RATE * 100) / 100);
    creatorNet = Math.round((gross - platformFee) * 100) / 100;
  } else if (type === "subscription") {
    // bearer=subaccount: Paystack's fee comes out of the creator's 85% share.
    platformFee = Math.round(gross * SUBSCRIPTION_PLATFORM_RATE * 100) / 100;
    creatorNet = Math.round((gross - platformFee - paystackFee) * 100) / 100;
  }
  const item = type === "premium" ? PLAN_LABEL[tier ?? ""] ?? "Premium" : (meta.item as string) || null;

  await rememberCard(admin, buyerId, data).catch((e) => console.error("remember card", e));

  const { error: insErr } = await admin.from("transactions").insert({
    reference, payment_type: type, buyer_id: buyerId,
    // Anonymous donations keep the organizer off the receipt, because organizers can read receipts that name them as creator.
    creator_id: type === "fundraiser" && meta.anonymous === true ? null : creatorId, gross_kes: gross, item,
    platform_fee_kes: platformFee, creator_net_kes: creatorNet, paystack_fee_kes: paystackFee,
    channel: data.channel ?? null, track_id: meta.track_id ?? null, status: "success",
    raw: { id: data.id, paid_at: data.paid_at, channel: data.channel, plan: planCode, card: data.authorization?.last4 ?? null },
  });
  const duplicate = insErr?.code === "23505";
  if (insErr && !duplicate) { console.error("ledger insert failed", insErr); return { ok: false, duplicate: false }; }

  // Unlock steps run once per reference: the receipt row above is unique on it.
  if (type === "premium") {
    if (!duplicate) {
      // Renewals carry no metadata and are always the buyer's own plan; one-off payments can cover linked accounts.
      const ids = !planCode && Array.isArray(meta.for_ids) && meta.for_ids.length ? (meta.for_ids as unknown[]).map(String) : [buyerId];
      for (const uid of [...new Set(ids)]) {
        if (uid !== buyerId) {
          const { data: linked } = await admin.rpc("is_linked_account", { _a: buyerId, _b: uid });
          if (linked !== true) { console.error("premium for unlinked account", reference); continue; }
        }
        const { error } = await admin.rpc("_grant_premium", { _uid: uid, _tier: tier, _days: 30 });
        if (error) console.error("grant premium failed", reference, error);
      }
    }
  } else if (type === "subscription" && creatorId) {
    const { data: sub } = await admin.from("subscriptions").select("last_reference, expires_at").eq("subscriber_id", buyerId).eq("creator_id", creatorId).maybeSingle();
    if (sub?.last_reference !== reference) {
      const base = sub && new Date(sub.expires_at) > new Date() ? new Date(sub.expires_at) : new Date();
      const expires = new Date(base.getTime() + 30 * 86400000).toISOString();
      await admin.from("subscriptions").upsert({ subscriber_id: buyerId, creator_id: creatorId, amount_kes: gross, status: "active", last_reference: reference, expires_at: expires }, { onConflict: "subscriber_id,creator_id" });
      await admin.from("creator_subscriptions").upsert({ subscriber_id: buyerId, creator_id: creatorId, amount: Math.round(gross), status: "active", started_at: new Date().toISOString(), expires_at: expires, canceled_at: null }, { onConflict: "subscriber_id,creator_id" });
    }
  } else if (type === "fundraiser") {
    // Count the donation once per payment reference (the function ignores a repeat). The money is already with the organizer,
    // so it is recorded even if the fundraiser ended while the donor was paying.
    let recordError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { error } = await admin.rpc("record_fundraiser_donation", {
        _reference: reference, _fundraiser: fundraiserId, _donor: buyerId, _amount: gross,
        _anonymous: meta.anonymous === true, _message: typeof meta.message === "string" ? meta.message : null,
      });
      recordError = error;
      if (!error) break;
      await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
    }
    // Still failing: answer with an error so Paystack sends the event again (the receipt exists, so the retry only re-runs this safe call).
    if (recordError) { console.error("record donation failed", reference, recordError); throw new Error("Could not record the donation yet"); }
  } else if (type === "gift") {
    // Show the gift in the live chat once.
    const sid = String(meta.stream_id ?? "");
    if (!duplicate && UUID.test(sid)) {
      const name = String(meta.item ?? "Live gift: Gift").replace(/^Live gift: /, "");
      const { error } = await admin.from("live_comments").insert({ stream_id: sid, user_id: buyerId, content: `🎁 ${name} · KES ${gross}` });
      if (error) console.error("gift comment failed", error);
    }
  } else if (type === "group_verify") {
    const gid = String(meta.group_id ?? "");
    if (UUID.test(gid)) await admin.from("chat_groups").update({ is_verified: true, verified_at: new Date().toISOString() }).eq("id", gid);
  } else if (type === "topup") {
    // Credit exactly once: a unique index on the note rejects a second insert for the same reference.
    const note = `Paystack top-up ${reference}`;
    const { error: crErr } = await admin.from("wallet_transactions").insert({ user_id: buyerId, type: "topup", amount: gross, counterparty: "Paystack", note });
    if (crErr && crErr.code !== "23505") console.error("top-up credit failed", crErr);
  }
  return { ok: true, duplicate };
}

/** Paystack subscription lifecycle: remember it so people can see and cancel auto-renewal; one Premium plan at a time. */
// deno-lint-ignore no-explicit-any
async function processSubscription(admin: Admin, event: string, data: any) {
  const planCode = planCodeOf(data.plan);
  const { data: plan } = planCode ? await admin.from("premium_plans").select("tier").eq("paystack_plan_code", planCode).maybeSingle() : { data: null };
  if (!plan) return;
  const userId = await userForCustomer(admin, data.customer);
  if (!userId) { console.error("subscription for unknown customer", data.subscription_code); return; }
  if (event === "subscription.create") {
    const { data: prev } = await admin.from("premium_billing").select("subscription_code, email_token, status, tier").eq("user_id", userId).maybeSingle();
    // Switching plans: stop the old card subscription so the person is never billed twice.
    if (prev?.subscription_code && prev.subscription_code !== data.subscription_code && prev.status === "active" && (prev.tier === "icons") === (plan.tier === "icons")) {
      await paystack("/subscription/disable", { body: { code: prev.subscription_code, token: prev.email_token } }).catch((e) => console.error("disable old", e));
    }
    if (plan.tier === "icons" && prev && prev.tier !== "icons" && prev.status === "active") return; // keep Premium as the main record
    await admin.from("premium_billing").upsert({
      user_id: userId, tier: plan.tier, subscription_code: data.subscription_code, email_token: data.email_token ?? null,
      status: "active", next_payment_at: data.next_payment_date ?? null, card_last4: data.authorization?.last4 ?? null,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id" });
  } else {
    const status = event === "invoice.payment_failed" ? "past_due" : "cancelled";
    await admin.from("premium_billing").update({ status, updated_at: new Date().toISOString() }).eq("user_id", userId).eq("subscription_code", data.subscription_code ?? data.subscription?.subscription_code ?? "");
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
    if (!secret) return json({ error: "Paystack is not configured" }, 503);
    const admin = serviceClient();
    const raw = await req.text();
    const signature = req.headers.get("x-paystack-signature");

    if (signature) {
      // ---- Paystack webhook ----
      const expected = await hmacSha512Hex(secret, raw);
      if (!safeEqual(expected, signature.toLowerCase())) return json({ error: "Invalid signature" }, 401);
      const event = JSON.parse(raw);
      // Aurora AI's payments (aai_ references) belong to Aurora AI: pass them on unchanged, with Paystack's signature,
      // to aurora-ai-paystack-webhook, which checks the signature again and asks Paystack before granting anything.
      if (/^aai_[0-9a-f]{32}$/.test(String(event.data?.reference ?? ""))) {
        const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/aurora-ai-paystack-webhook`, {
          method: "POST", headers: { "Content-Type": "application/json", "x-paystack-signature": signature }, body: raw,
        }).catch((e) => { console.error("aurora ai forward", e); return null; });
        // if Aurora AI couldn't take it, let Paystack send it again later
        return r?.ok ? json({ received: true, forwarded: true }) : json({ error: "Try again" }, 502);
      }
      if (event.event === "charge.success") await processCharge(admin, event.data);
      else if (["subscription.create", "subscription.disable", "subscription.not_renew", "invoice.payment_failed"].includes(event.event)) {
        await processSubscription(admin, event.event, event.data);
      }
      return json({ received: true }); // always 200 so Paystack stops retrying
    }

    // ---- Client-triggered verification fallback (authenticated buyer) ----
    const me = await caller(req);
    if (!me) return json({ error: "Unauthorized" }, 401);
    const { reference } = JSON.parse(raw || "{}");
    if (!reference || typeof reference !== "string") return json({ error: "reference required" }, 400);
    const d = await paystack(`/transaction/verify/${encodeURIComponent(reference)}`).catch(() => null);
    if (!d) return json({ error: "Could not verify payment" }, 502);
    if (d.status !== "success") return json({ status: d.status ?? "pending" });
    if (d.metadata?.buyer_id !== me.id) return json({ error: "Not your payment" }, 403);
    const res = await processCharge(admin, d);
    return json({ status: res.ok ? "success" : "failed" });
  } catch (e) {
    console.error("paystack-webhook", e);
    return json({ error: "Unexpected error" }, 500);
  }
});
