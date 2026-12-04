import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createRemoteJWKSet, jwtVerify } from "npm:jose@5";

/**
 * POST /functions/v1/firebase-verify-sync   (signed-in Supabase users)
 *   { idToken }  — a Firebase ID token. We verify its signature against Google's keys, then record what it proves:
 *   email_verified=true  -> profiles.email_verified
 *   phone_number present -> profiles.phone_verified (+ private user_verifications.phone_e164)
 * Secret: FIREBASE_PROJECT_ID. The browser can never set these flags itself.
 */
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const jwks = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));
const E164 = /^\+[1-9]\d{7,14}$/;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const auth = req.headers.get("Authorization");
    if (!auth?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: u } = await asUser.auth.getUser(auth.replace("Bearer ", ""));
    const uid = u?.user?.id;
    if (!uid) return json({ error: "Unauthorized" }, 401);

    const projectId = Deno.env.get("FIREBASE_PROJECT_ID");
    if (!projectId) return json({ error: "Verification is not configured yet (FIREBASE_PROJECT_ID missing)." }, 503);
    const { idToken } = await req.json().catch(() => ({}));
    if (typeof idToken !== "string" || idToken.length < 100) return json({ error: "Missing Firebase token." }, 400);

    let claims: Record<string, any>;
    try {
      ({ payload: claims } = await jwtVerify(idToken, jwks, { issuer: `https://securetoken.google.com/${projectId}`, audience: projectId }));
    } catch {
      return json({ error: "That verification expired or is invalid. Please try again." }, 401);
    }

    const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const now = new Date().toISOString();
    const row: Record<string, unknown> = { user_id: uid, firebase_uid: claims.user_id ?? claims.sub, updated_at: now };
    const flags: Record<string, unknown> = {};
    const result = { emailVerified: false, phoneVerified: false, phone: null as string | null };

    if (claims.email_verified === true && typeof claims.email === "string") {
      row.email = claims.email; row.email_verified_at = now; flags.email_verified = true; result.emailVerified = true;
    }
    const phone = claims.phone_number;
    if (typeof phone === "string" && E164.test(phone)) {
      const { data: taken } = await db.from("user_verifications").select("user_id").eq("phone_e164", phone).neq("user_id", uid).maybeSingle();
      if (taken) return json({ error: "That phone number is already verified on another account." }, 409);
      row.phone_e164 = phone; row.phone_verified_at = now; flags.phone_verified = true; flags.phone_verified_at = now;
      result.phoneVerified = true; result.phone = phone;
    }
    if (!result.emailVerified && !result.phoneVerified) return json({ error: "Nothing verified yet." }, 400);

    const { error: e1 } = await db.from("user_verifications").upsert(row, { onConflict: "user_id" });
    if (e1) return json({ error: "Could not save verification." }, 500);
    const { error: e2 } = await db.from("profiles").update(flags).eq("user_id", uid);
    if (e2) return json({ error: "Could not update your profile." }, 500);
    return json(result);
  } catch (e) {
    console.error("firebase-verify-sync", e);
    return json({ error: "Something went wrong." }, 500);
  }
});
