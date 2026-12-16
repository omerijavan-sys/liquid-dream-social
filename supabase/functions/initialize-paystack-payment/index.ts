import {
  cors, json, serviceClient, caller, paystack, ensurePlan, ensureCustomer,
  COIN_KES, TIP_MIN_KES, TIP_PLATFORM_RATE, SUBSCRIPTION_PLATFORM_RATE, PLAN_LABEL, GIFT_AMOUNTS, GIFT_PLATFORM_RATE,
} from "../_shared/paystack.ts";

const GROUP_VERIFY_KES = 100;
const TYPES = ["tip", "subscription", "topup", "group_verify", "premium", "gift", "fundraiser"];
const FUNDRAISER_MIN_KES = 50;

/**
 * Starts a Paystack checkout.
 *  - gift: a live gift, split with the host's subaccount: 5% to Primegram (0% for founding creators).
 *  - tip / subscription: split with the creator's Paystack subaccount, so their share settles to their M-Pesa or bank.
 *  - fundraiser: a donation, split with the organizer's subaccount like a tip (10% to Primegram). Only while the fundraiser is active.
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
    let streamId: string | null = null;
    let giftRate = 0;
    let forIds: string[] | null = null;
    let fundraiserId: string | null = null;
    let anonymous = false;
    let donorMessage: string | null = null;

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
    } else if (paymentType === "tip" || paymentType === "subscription" || paymentType === "gift" || paymentType === "fundraiser") {
      if (paymentType === "fundraiser") {
        fundraiserId = String(body.fundraiser_id ?? "");
        if (!/^[0-9a-f-]{36}$/i.test(fundraiserId)) return json({ error: "fundraiser_id required" }, 400);
        const { data: fr } = await admin.from("fundraisers").select("organizer_id, title, status, ends_at").eq("id", fundraiserId).maybeSingle();
        if (!fr) return json({ error: "Fundraiser not found" }, 404);
        if (fr.status !== "active" || new Date(fr.ends_at) <= new Date()) return json({ error: "This fundraiser is no longer taking donations" }, 409);
        const { data: blocked } = await admin.from("user_blocks").select("blocker_id").or(`and(blocker_id.eq.${buyerId},blocked_id.eq.${fr.organizer_id}),and(blocker_id.eq.${fr.organizer_id},blocked_id.eq.${buyerId})`).limit(1);
        if (blocked?.length) return json({ error: "You can't donate to this fundraiser" }, 403);
        if (!Number.isFinite(amount) || amount < FUNDRAISER_MIN_KES) return json({ error: `The smallest donation is ${FUNDRAISER_MIN_KES} KES` }, 400);
        body.creator_id = fr.organizer_id;
        anonymous = body.anonymous === true;
        donorMessage = typeof body.message === "string" ? [...body.message].map((ch: string) => (ch.charCodeAt(0) < 32 ? " " : ch)).join("").trim().slice(0, 200) || null : null;
        item = `Fundraiser: ${String(fr.title).replace(/[^\p{L}\p{N} ]/gu, "").slice(0, 40)}`;
      }
      if (paymentType === "gift") {
        streamId = String(body.stream_id ?? "");
        if (!/^[0-9a-f-]{36}$/i.test(streamId)) return json({ error: "stream_id required" }, 400);
        const { data: live } = await admin.from("live_streams").select("host_id, status").eq("id", streamId).maybeSingle();
        if (!live) return json({ error: "Live not found" }, 404);
        if (live.status !== "live") return json({ error: "This live has ended" }, 409);
        if (!GIFT_AMOUNTS.includes(amount)) return json({ error: "Pick a valid gift" }, 400);
        body.creator_id = live.host_id;
        const { data: founding } = await admin.from("profiles").select("founding_creator_until").eq("user_id", live.host_id).maybeSingle();
        giftRate = founding?.founding_creator_until && new Date(founding.founding_creator_until) > new Date() ? 0 : GIFT_PLATFORM_RATE;
        item = `Live gift: ${String(body.gift ?? "Gift").replace(/[^\p{L}\p{N} ]/gu, "").slice(0, 24) || "Gift"}`;
      }
      creatorId = String(body.creator_id ?? "");
      if (!creatorId) return json({ error: "creator_id required" }, 400);
      if (creatorId === buyerId) return json({ error: "You can't pay yourself" }, 400);
      const { data: acct } = await admin.from("creator_payout_accounts").select("paystack_subaccount_code, active").eq("user_id", creatorId).maybeSingle();
      if (!acct?.paystack_subaccount_code || !acct.active) return json({ error: paymentType === "gift" ? "This host hasn't set up payouts yet, so they can't receive gifts" : "This creator hasn't set up payouts yet" }, 409);
      subaccount = acct.paystack_subaccount_code;
      if (paymentType === "subscription") {
        const { data: cp } = await admin.from("creator_profiles").select("monthly_price").eq("user_id", creatorId).maybeSingle();
        if (!cp?.monthly_price) return json({ error: "This creator has no subscription price" }, 409);
        amount = Number(cp.monthly_price);
        item = "Creator subscription";
      } else if (paymentType === "tip") {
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
      // Premium can also cover accounts linked to yours (one month each); only your own plan renews on a card.
      const wanted = Array.isArray(body.for_ids) && body.for_ids.length ? [...new Set((body.for_ids as unknown[]).map(String))] : [buyerId];
      if (wanted.length > 6 || wanted.some((id) => !/^[0-9a-f-]{36}$/i.test(id))) return json({ error: "Pick up to 6 of your accounts" }, 400);
      for (const id of wanted) {
        if (id === buyerId) continue;
        const { data: linked } = await admin.rpc("is_linked_account", { _a: buyerId, _b: id });
        if (linked !== true) return json({ error: "You can only buy Premium for accounts linked to yours" }, 403);
      }
      forIds = wanted;
      amount = plan.price * wanted.length;
      item = PLAN_LABEL[tier] + (wanted.length > 1 ? ` × ${wanted.length} accounts` : wanted[0] !== buyerId ? " for a linked account" : "");
      if (method === "card" && wanted.length === 1 && wanted[0] === buyerId) planCode = plan.planCode; // renews monthly on this card
    }
    if (!Number.isFinite(amount) || amount < 10 || amount > 150000) return json({ error: "Amount must be between 10 and 150,000 KES" }, 400);

    const platformFee = paymentType === "group_verify" || paymentType === "premium" ? amount
      : paymentType === "topup" ? 0
      : Math.round(amount * (paymentType === "tip" || paymentType === "fundraiser" ? TIP_PLATFORM_RATE : paymentType === "gift" ? giftRate : SUBSCRIPTION_PLATFORM_RATE) * 100) / 100;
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
        platform_fee_kes: platformFee, creator_net_kes: creatorNet, track_id: body.track_id ?? null, group_id: groupId, stream_id: streamId, for_ids: forIds,
        fundraiser_id: fundraiserId, anonymous, message: donorMessage,
      },
    };
    if (origin) payload.callback_url = origin;
    if (planCode) payload.plan = planCode;
    if (subaccount && (paymentType === "tip" || paymentType === "gift" || paymentType === "fundraiser")) {
      // Flat cut to Primegram (tips 10%, gifts 5%); Primegram pays Paystack's fee, so the creator gets the exact rest.
      payload.subaccount = subaccount;
      // At least 1 subunit: Paystack would otherwise fall back to the subaccount's default percentage.
      payload.transaction_charge = Math.max(1, Math.round(platformFee * 100));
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
