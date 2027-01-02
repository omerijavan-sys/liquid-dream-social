// Crowded Lives are watched through Cloudflare Realtime SFU: the host sends one copy of the video there and
// Cloudflare sends it to everyone who doesn't fit on a direct connection.
// Needs the secrets CLOUDFLARE_SFU_APP_ID and CLOUDFLARE_SFU_APP_TOKEN; without them it says configured: false and
// Live keeps its direct connections only. Cloudflare: 1,000 GB a month free (shared with TURN), then $0.05/GB.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const SESSION = /^[A-Za-z0-9_-]{8,128}$/;
const TRACKS = ["audio", "video"];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
  const url = Deno.env.get("SUPABASE_URL")!;
  const { data: u } = await createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } }).auth.getUser(auth.slice(7));
  if (!u?.user || u.user.is_anonymous) return json({ error: "Unauthorized" }, 401);

  const app = Deno.env.get("CLOUDFLARE_SFU_APP_ID");
  const token = Deno.env.get("CLOUDFLARE_SFU_APP_TOKEN");
  if (!app || !token) return json({ configured: false });

  const body = await req.json().catch(() => null) as { action?: string; stream_id?: string; sdp?: string; session?: string; tracks?: { mid?: string; trackName?: string }[] } | null;
  if (body?.action === "status") return json({ configured: true });
  if (!body?.stream_id) return json({ error: "Bad request" }, 400);

  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: live } = await db.from("live_streams").select("host_id,status,sfu_session").eq("id", body.stream_id).maybeSingle();
  if (!live || live.status !== "live") return json({ error: "This live has ended" }, 404);

  const cf = async (path: string, method: string, payload?: unknown) => {
    const r = await fetch(`https://rtc.live.cloudflare.com/v1/apps/${encodeURIComponent(app)}${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: payload === undefined ? undefined : JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    const out = await r.json().catch(() => ({})) as Record<string, any>;
    if (!r.ok || out.errorCode || out.tracks?.some((t: any) => t.errorCode)) throw new Error(`Cloudflare ${r.status} ${out.errorCode ?? out.tracks?.find((t: any) => t.errorCode)?.errorCode ?? ""}`);
    return out;
  };

  try {
    if (body.action === "publish") {
      if (live.host_id !== u.user.id) return json({ error: "Only the host can do that" }, 403);
      const tracks = (body.tracks ?? []).filter((t) => t.mid && TRACKS.includes(t.trackName ?? "")).slice(0, 2);
      if (!body.sdp || !tracks.length) return json({ error: "Bad request" }, 400);
      const { sessionId } = await cf("/sessions/new", "POST");
      const out = await cf(`/sessions/${sessionId}/tracks/new`, "POST", {
        sessionDescription: { type: "offer", sdp: body.sdp },
        tracks: tracks.map((t) => ({ location: "local", mid: t.mid, trackName: t.trackName })),
      });
      const { error } = await db.from("live_streams").update({ sfu_session: sessionId }).eq("id", body.stream_id);
      if (error) throw error;
      return json({ configured: true, answer: out.sessionDescription?.sdp });
    }
    if (body.action === "watch") {
      if (!live.sfu_session) return json({ configured: true, waiting: true });
      const { sessionId } = await cf("/sessions/new", "POST");
      const out = await cf(`/sessions/${sessionId}/tracks/new`, "POST", {
        tracks: TRACKS.map((trackName) => ({ location: "remote", sessionId: live.sfu_session, trackName })),
      });
      return json({ configured: true, session: sessionId, offer: out.sessionDescription?.sdp });
    }
    if (body.action === "answer") {
      if (!body.sdp || !SESSION.test(body.session ?? "") || body.session === live.sfu_session) return json({ error: "Bad request" }, 400);
      await cf(`/sessions/${body.session}/renegotiate`, "PUT", { sessionDescription: { type: "answer", sdp: body.sdp } });
      return json({ configured: true });
    }
    return json({ error: "Bad request" }, 400);
  } catch (e) {
    console.error("live-sfu", e);
    return json({ error: "The video relay didn't answer" }, 502);
  }
});
