import {
  cors, json, serviceClient, caller, paystack, ensurePlan, ensureCustomer,
  COIN_KES, TIP_MIN_KES, TIP_PLATFORM_RATE, SUBSCRIPTION_PLATFORM_RATE, PLAN_LABEL,
} from "../_shared/paystack.ts";

const GROUP_VERIFY_KES = 100;
const TYPES = ["tip", "subscription", "topup", "group_verify", "premium"];

/**
 * Starts a Paystack checkout.
 *  - tip / subscription: split with the creator's Paystack subaccount, so their share settles to their M-Pesa or bank.
 *  - topup: buys Prime Coins (whole coins, 1 coin = 50 KES), paid to Primegram's own account.
 *  - premium: a Premium tier or app icons. By card it becomes a monthly Paystack subscription on that card;
 *    by M-Pesa it is one month.
 */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    if (!Deno.env.get("PAYSTACK_SECRET_KEY")) return json({ error: "Paystack is not configured" }, 503);
    const me = await caller(req);
    if (!me) return json({ error: "Unauthorized" }, 401);
    const buyerId = me.id;

    const body = await req.json().catch(() => ({}));
    const paymentType = String(body.payment_type ?? "");
    if (!TYPES.includes(paymentType)) return json({ error: "Invalid payment_type" }, 400);
    let amount = Math.round(Number(body.amount_kes) * 100) / 100;
    const email = String(me.email || body.buyer_email || "").trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) return json({ error: "A valid email is required" }, 400);
    const method = body.method === "card" ? "card" : body.method === "mpesa" ? "mpesa" : "any";

    const admin = serviceClient();
    let creatorId: string | null = null;
    let subaccount: string | null = null;
    let groupId: string | null = null;
    let tier: string | null = null;
    let planCode: string | null = null;
    let item = "";

    if (paymentType === "group_verify") {
      groupId = String(body.group_id ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(groupId)) return json({ error: "group_id required" }, 400);
      const { data: g } = await admin.from("chat_groups").select("id, created_by, is_verified").eq("id", groupId).maybeSingle();
      if (!g) return json({ error: "Group not found" }, 404);
      if (g.is_verified) return json({ error: "This group is already verified" }, 409);
      const { data: mem } = await admin.from("chat_group_members").select("role").eq("group_id", groupId).eq("user_id", buyerId).maybeSingle();
      if (g.created_by !== buyerId && mem?.role !== "admin") return json({ error: "Only group admins can verify the group" }, 403);
      amount = GROUP_VERIFY_KES;
      item = "Group verification";
    } else if (paymentType === "tip" || paymentType === "subscription") {
      creatorId = String(body.creator_id ?? "");
      if (!creatorId) return json({ error: "creator_id required" }, 400);
      if (creatorId === buyerId) return json({ error: "You can't pay yourself" }, 400);
      const { data: acct } = await admin.from("creator_payout_accounts").select("paystack_subaccount_code, active").eq("user_id", creatorId).maybeSingle();
      if (!acct?.paystack_subaccount_code || !acct.active) return json({ error: "This creator hasn't set up payouts yet" }, 409);
      subaccount = acct.paystack_subaccount_code;
      if (paymentType === "subscription") {
        const { data: cp } = await admin.from("creator_profiles").select("monthly_price").eq("user_id", creatorId).maybeSingle();
        if (!cp?.monthly_price) return json({ error: "This creator has no subscription price" }, 409);
        amount = Number(cp.monthly_price);
        item = "Creator subscription";
      } else {
        if (!Number.isFinite(amount) || amount < TIP_MIN_KES) return json({ error: `The smallest tip is ${TIP_MIN_KES} KES` }, 400);
        item = "Tip";
      }
    } else if (paymentType === "topup") {
      // Prime Coins: whole coins only.
      if (!Number.isFinite(amount) || amount < COIN_KES || amount % COIN_KES !== 0) return json({ error: `Top up in whole Prime Coins (multiples of ${COIN_KES} KES)` }, 400);
      item = `${amount / COIN_KES} Prime Coin${amount === COIN_KES ? "" : "s"}${body.add_card ? " · card added" : ""}`;
    } else {
      tier = String(body.tier ?? "");
      const plan = await ensurePlan(admin, tier);
      amount = plan.price;
      item = PLAN_LABEL[tier];
      if (method === "card") planCode = plan.planCode; // renews monthly on this card
    }
    if (!Number.isFinite(amount) || amount < 10 || amount > 150000) return json({ error: "Amount must be between 10 and 150,000 KES" }, 400);

    const platformFee = paymentType === "group_verify" || paymentType === "premium" ? amount
      : paymentType === "topup" ? 0
      : Math.round(amount * (paymentType === "tip" ? TIP_PLATFORM_RATE : SUBSCRIPTION_PLATFORM_RATE) * 100) / 100;
    const creatorNet = creatorId ? Math.round((amount - platformFee) * 100) / 100 : 0;
    const reference = `pg_${crypto.randomUUID().replace(/-/g, "")}`;
    const origin = String(body.callback_url ?? "").startsWith("https://") ? String(body.callback_url) : undefined;

    // Remember the Paystack customer first, so monthly renewals (which carry no metadata) can be matched to this person.
    await ensureCustomer(admin, buyerId, email).catch((e) => console.error("customer", e));

    const payload: Record<string, unknown> = {
      email,
      amount: Math.round(amount * 100), // KES subunits
      currency: "KES",
      reference,
      channels: method === "card" || planCode ? ["card"] : method === "mpesa" ? ["mobile_money"] : ["mobile_money", "card"],
      metadata: {
        buyer_id: buyerId, creator_id: creatorId, payment_type: paymentType, amount_kes: amount, tier, item,
        platform_fee_kes: platformFee, creator_net_kes: creatorNet, track_id: body.track_id ?? null, group_id: groupId,
      },
    };
    if (origin) payload.callback_url = origin;
    if (planCode) payload.plan = planCode;
    if (subaccount && paymentType === "tip") {
      // Flat 10% to Primegram; Primegram pays Paystack's fee, so the creator gets exactly 90% (45 of every 50 KES).
      payload.subaccount = subaccount;
      payload.transaction_charge = Math.round(platformFee * 100);
      payload.bearer = "account";
    } else if (subaccount) {
      payload.subaccount = subaccount;
      payload.bearer = "subaccount";
    }

    const d = await paystack("/transaction/initialize", { body: payload });
    return json({ authorization_url: d.authorization_url, access_code: d.access_code, reference: d.reference ?? reference, amount_kes: amount });
  } catch (e) {
    console.error("initialize-paystack-payment", e);
    return json({ error: e instanceof Error ? e.message : "Unexpected error" }, (e as { status?: number }).status ?? 500);
  }
});
