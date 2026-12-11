import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-paystack-signature" };
export const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

/** 1 Prime Coin = 50 KES. Top-ups are whole coins. */
export const COIN_KES = 50;
/** Tips: at least 50 KES; Primegram keeps 10% (5 of every 50), the creator gets the rest straight to M-Pesa or bank. */
export const TIP_MIN_KES = 50;
export const TIP_PLATFORM_RATE = 0.1;
/** Live gifts: Primegram keeps 5% (founding creators 0%); the host gets the rest straight to M-Pesa or bank. */
export const GIFT_AMOUNTS = [10, 20, 50, 100, 200, 500, 1000, 5000];
export const GIFT_PLATFORM_RATE = 0.05;
/** Creator subscriptions keep the old split: 15% to Primegram, Paystack's fee from the creator's share. */
export const SUBSCRIPTION_PLATFORM_RATE = 0.15;

export const PLAN_LABEL: Record<string, string> = {
  standard: "Primegram Premium Standard", pro: "Primegram Premium Pro", max: "Primegram Premium Max",
  ultra: "Primegram Premium Ultra", icons: "Primegram App icons",
};

export const serviceClient = () =>
  createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

/** The signed-in user calling a function, from their Supabase session. */
export async function caller(req: Request): Promise<{ id: string; email: string } | null> {
  const h = req.headers.get("Authorization");
  if (!h?.startsWith("Bearer ")) return null;
  const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: h } } });
  const { data } = await anon.auth.getClaims(h.replace("Bearer ", ""));
  const id = data?.claims?.sub as string | undefined;
  if (!id) return null;
  return { id, email: String(data?.claims?.email ?? "").trim() };
}

// deno-lint-ignore no-explicit-any
export async function paystack(path: string, init: { method?: string; body?: unknown } = {}): Promise<any> {
  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!secret) throw Object.assign(new Error("Paystack is not configured"), { status: 503 });
  const r = await fetch(`https://api.paystack.co${path}`, {
    method: init.method ?? (init.body ? "POST" : "GET"),
    headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d?.status) throw Object.assign(new Error(d?.message || `Paystack error (${r.status})`), { status: 502 });
  return d.data;
}

/** Price and Paystack monthly plan for a Premium tier (or app icons). Creates the plan the first time it's needed. */
// deno-lint-ignore no-explicit-any
export async function ensurePlan(admin: any, tier: string): Promise<{ price: number; planCode: string }> {
  const { data: row } = await admin.from("premium_plans").select("price_kes, paystack_plan_code").eq("tier", tier).maybeSingle();
  if (!row) throw Object.assign(new Error("Unknown plan"), { status: 400 });
  if (row.paystack_plan_code) return { price: Number(row.price_kes), planCode: row.paystack_plan_code };
  const plan = await paystack("/plan", { body: { name: PLAN_LABEL[tier] ?? tier, interval: "monthly", amount: Number(row.price_kes) * 100, currency: "KES" } });
  await admin.from("premium_plans").update({ paystack_plan_code: plan.plan_code, updated_at: new Date().toISOString() }).eq("tier", tier);
  return { price: Number(row.price_kes), planCode: plan.plan_code };
}

/** The Paystack customer for a user, created and remembered on first use, so renewals can be matched to them. */
// deno-lint-ignore no-explicit-any
export async function ensureCustomer(admin: any, userId: string, email: string): Promise<string> {
  const { data: row } = await admin.from("billing_customers").select("customer_code").eq("user_id", userId).maybeSingle();
  if (row?.customer_code) return row.customer_code;
  const c = await paystack("/customer", { body: { email, metadata: { user_id: userId } } });
  await admin.from("billing_customers").upsert({ user_id: userId, customer_code: c.customer_code, email, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  return c.customer_code;
}
