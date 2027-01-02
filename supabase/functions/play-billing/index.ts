// Google Play subscriptions for Primegram X and PIXEL.
//   POST { action: "verify", app, purchaseToken }   from a signed-in app after a purchase or "Restore"
//   POST ?key=PLAY_RTDN_SECRET                       Google's real-time notifications (renewals, cancellations, refunds)
// Nothing is unlocked on the phone's word: every purchase is read back from Google first.
// Secrets: GOOGLE_PLAY_SERVICE_ACCOUNT (the service account's JSON file), PLAY_RTDN_SECRET.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const APPS = {
  primegram: { pkg: "com.primegram.app", products: ["premium_standard", "premium_pro", "premium_max", "premium_ultra"] },
  pixel: { pkg: "com.pixel.social", products: ["pixel_spark", "pixel_nova", "pixel_eclipse"] },
} as const;
type App = keyof typeof APPS;

const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

const b64url = (data: Uint8Array | string) =>
  btoa(String.fromCharCode(...(typeof data === "string" ? new TextEncoder().encode(data) : data))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function googleToken(account: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: account.client_email, scope: "https://www.googleapis.com/auth/androidpublisher", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 };
  const unsigned = `${b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${b64url(JSON.stringify(claims))}`;
  const der = Uint8Array.from(atob(account.private_key.replace(/-----[^-]+-----|\s/g, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${b64url(signature)}` }),
  });
  if (!res.ok) throw new Error(`Google sign-in failed: ${res.status}`);
  return (await res.json()).access_token as string;
}

const hash = async (token: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))), (b) => b.toString(16).padStart(2, "0")).join("");

type Purchase = {
  subscriptionState: string;
  acknowledgementState?: string;
  linkedPurchaseToken?: string;
  externalAccountIdentifiers?: { obfuscatedExternalAccountId?: string };
  lineItems?: { productId: string; expiryTime?: string }[];
};
/** Cancelled plans stay until the paid time runs out; a grace period keeps access while Google retries the card. */
const ENTITLED = ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"];

/** Reads the purchase from Google, records it and updates the person's plan. `caller` is set when a person asked. */
async function sync(app: App, purchaseToken: string, access: string, caller?: string, revoked = false) {
  const { pkg, products } = APPS[app];
  const base = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${pkg}/purchases`;
  const headers = { Authorization: `Bearer ${access}` };
  const res = await fetch(`${base}/subscriptionsv2/tokens/${encodeURIComponent(purchaseToken)}`, { headers });
  if (!res.ok) throw Object.assign(new Error("Google doesn't know this purchase"), { status: res.status === 404 || res.status === 400 ? 400 : 502 });
  const purchase = (await res.json()) as Purchase;
  const item = (purchase.lineItems ?? []).find((line) => (products as readonly string[]).includes(line.productId));
  if (!item) throw Object.assign(new Error("Unknown plan"), { status: 400 });
  const db = admin();
  const id = await hash(purchaseToken);
  const known = (await db.from("play_purchases").select("user_id").eq("token_hash", id).maybeSingle()).data?.user_id as string | undefined;
  const owner = purchase.externalAccountIdentifiers?.obfuscatedExternalAccountId ?? known;
  if (!owner) throw Object.assign(new Error("This purchase isn't linked to an account"), { status: 400 });
  // A purchase belongs to the account that made it; someone else's token unlocks nothing.
  if (caller && owner !== caller) throw Object.assign(new Error("This subscription belongs to another account. Sign in to that one."), { status: 403 });
  const expires = item.expiryTime ?? null;
  const entitled = !revoked && ENTITLED.includes(purchase.subscriptionState) && !!expires && Date.parse(expires) > Date.now();
  const saved = await db.from("play_purchases").upsert({ token_hash: id, app, user_id: owner, product_id: item.productId, token: purchaseToken, state: purchase.subscriptionState, entitled, expires_at: expires, updated_at: new Date().toISOString() });
  if (saved.error) throw saved.error;
  // An upgrade replaces the earlier purchase.
  if (entitled && purchase.linkedPurchaseToken) await db.from("play_purchases").update({ entitled: false, state: "REPLACED" }).eq("token_hash", await hash(purchase.linkedPurchaseToken));
  const applied = await db.rpc("apply_play_subscription", { _app: app, _user: owner });
  if (applied.error) throw applied.error;
  // Google refunds a subscription that isn't acknowledged within three days.
  if (entitled && purchase.acknowledgementState === "ACKNOWLEDGEMENT_STATE_PENDING") {
    const ack = await fetch(`${base}/subscriptions/${item.productId}/tokens/${encodeURIComponent(purchaseToken)}:acknowledge`, { method: "POST", headers });
    if (!ack.ok) throw Object.assign(new Error("Couldn't confirm the purchase with Google"), { status: 502 });
  }
  return { entitled, productId: item.productId, expiresAt: expires };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const url = new URL(req.url);
    const key = url.searchParams.get("key");
    const secret = Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT");

    if (key !== null) {
      const expected = Deno.env.get("PLAY_RTDN_SECRET");
      if (!expected || key !== expected) return json({ error: "Forbidden" }, 403);
      if (!secret) return json({ error: "Not set up" }, 503);
      const body = await req.json();
      const note = JSON.parse(atob(body?.message?.data ?? "e30="));
      const app = (Object.keys(APPS) as App[]).find((name) => APPS[name].pkg === note.packageName);
      const token = note.subscriptionNotification?.purchaseToken ?? note.voidedPurchaseNotification?.purchaseToken;
      if (!app || !token) return json({ ok: true });
      // 12 = revoked; a voided purchase is a refund or chargeback.
      const revoked = !!note.voidedPurchaseNotification || note.subscriptionNotification?.notificationType === 12;
      await sync(app, token, await googleToken(JSON.parse(secret)), undefined, revoked);
      return json({ ok: true });
    }

    const auth = req.headers.get("Authorization") ?? "";
    const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const user = (await anon.auth.getUser(auth.replace("Bearer ", ""))).data.user;
    if (!user) return json({ error: "Sign in first" }, 401);
    const body = await req.json().catch(() => ({}));
    const app = String(body.app ?? "") as App;
    const token = String(body.purchaseToken ?? "");
    if (body.action !== "verify" || !(app in APPS) || token.length < 10 || token.length > 1000) return json({ error: "Bad request" }, 400);
    if (!secret) return json({ error: "Subscriptions aren't open yet" }, 503);
    return json(await sync(app, token, await googleToken(JSON.parse(secret)), user.id));
  } catch (error) {
    const status = (error as { status?: number }).status ?? 500;
    console.error("play-billing", error instanceof Error ? error.message : error);
    return json({ error: status < 500 && error instanceof Error ? error.message : "Couldn't check the purchase. Try again." }, status);
  }
});
