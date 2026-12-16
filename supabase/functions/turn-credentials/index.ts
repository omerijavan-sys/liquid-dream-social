// Returns fresh TURN/STUN ICE servers for WebRTC calls.
// Only signed-in (non-guest) users get relay credentials, so the paid TURN quota can't be drained with the public key.
// Relays, cheapest first: Cloudflare TURN (CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN; 1 TB/month free, then
// $0.05/GB), then Metered (METERED_DOMAIN + METERED_API_KEY). With neither, the app falls back to a free public relay.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const { data: u } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } })
    .auth.getUser(auth.slice(7));
  if (!u?.user || u.user.is_anonymous) return json({ error: "Unauthorized" }, 401);

  const cfKey = Deno.env.get("CLOUDFLARE_TURN_KEY_ID");
  const cfToken = Deno.env.get("CLOUDFLARE_TURN_API_TOKEN");
  if (cfKey && cfToken) {
    try {
      const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(cfKey)}/credentials/generate-ice-servers`, {
        method: "POST",
        headers: { Authorization: `Bearer ${cfToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ ttl: 86400 }),
        signal: AbortSignal.timeout(5000),
      });
      if (r.ok) {
        const body = await r.json() as { iceServers?: unknown };
        // Newer API returns a list; older returns one object.
        const list = Array.isArray(body.iceServers) ? body.iceServers : body.iceServers ? [body.iceServers] : [];
        // Port 53 is blocked by many browsers; drop those URLs.
        const iceServers = list.map((s) => {
          const o = s as { urls: string | string[]; username?: string; credential?: string };
          const urls = (Array.isArray(o.urls) ? o.urls : [o.urls]).filter((u) => !/:53(\?|$)/.test(u));
          return { ...o, urls };
        }).filter((o) => o.urls.length);
        if (iceServers.length) return json({ iceServers, source: "cloudflare" });
      }
    } catch (_) { /* fall through */ }
  }

  const domain = Deno.env.get("METERED_DOMAIN");
  const key = Deno.env.get("METERED_API_KEY");
  if (domain && key) {
    try {
      const r = await fetch(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(5000) });
      if (r.ok) {
        const iceServers = await r.json();
        if (Array.isArray(iceServers) && iceServers.length) return json({ iceServers, source: "metered" });
      }
    } catch (_) { /* fall through */ }
  }
  return json({ iceServers: [], source: "none" });
});
