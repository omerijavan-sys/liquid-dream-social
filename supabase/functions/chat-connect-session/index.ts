// Aurora Chat: trades the one-time code from primegramx.co.ke/connect for a real Primegram session.
// The code only works with the secret (verifier) the chat app started with, and only once.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ORIGINS = ["https://aurora-empire.vercel.app"];
const cors = (origin: string | null) => ({
  "Access-Control-Allow-Origin": origin && ORIGINS.includes(origin) ? origin : ORIGINS[0],
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Vary": "Origin",
});

Deno.serve(async (req) => {
  const headers = { ...cors(req.headers.get("origin")), "Content-Type": "application/json" };
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers });
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  const body = await req.json().catch(() => ({}));
  const code = typeof body.code === "string" ? body.code : "";
  const verifier = typeof body.verifier === "string" ? body.verifier : "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const { data: uid, error } = await admin.rpc("connect_redeem", { p_app: "aurora-chat", p_code: code, p_verifier: verifier });
  if (error || !uid) return json({ error: "That sign-in didn’t finish. Press Sign in with Primegram again." }, 400);

  const { data: user, error: userError } = await admin.auth.admin.getUserById(uid as string);
  const email = user?.user?.email;
  if (userError || !email) return json({ error: "This Primegram account has no email address, so Aurora Chat can’t sign it in yet." }, 400);

  // A one-use link, spent at once, so the app receives an ordinary session for this person.
  const { data: link, error: linkError } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const hash = link?.properties?.hashed_token;
  if (linkError || !hash) return json({ error: "Couldn’t sign you in. Try again in a minute." }, 500);
  const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data: session, error: sessionError } = await anon.auth.verifyOtp({ token_hash: hash, type: "magiclink" });
  if (sessionError || !session.session) return json({ error: "Couldn’t sign you in. Try again in a minute." }, 500);

  return json({ access_token: session.session.access_token, refresh_token: session.session.refresh_token });
});
