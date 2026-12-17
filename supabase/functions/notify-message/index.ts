// Sends Android pushes (Firebase Cloud Messaging v1): direct and group messages, incoming calls, activity (likes, comments,
// follows, mentions) and wallet alerts, so they arrive even when the app is completely closed.
// Secret needed: FCM_SERVICE_ACCOUNT (the full Firebase service-account JSON).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const b64u = (b: ArrayBuffer | string) => {
  const bytes = typeof b === "string" ? new TextEncoder().encode(b) : new Uint8Array(b);
  let s = ""; bytes.forEach((x) => (s += String.fromCharCode(x)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

async function accessToken(sa: { client_email: string; private_key: string }) {
  const now = Math.floor(Date.now() / 1000);
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 }));
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(`${head}.${claim}`));
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${head}.${claim}.${b64u(sig)}` }),
  });
  if (!r.ok) throw new Error(`FCM auth failed (${r.status}) ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).access_token as string;
}

type Msg = Record<string, unknown>;

async function suggest(name: string, text: string): Promise<string[]> {
  const fallback = ["👍", "Okay", "Thanks!"];
  if (!text.trim()) return fallback;
  try {
    const key = Deno.env.get("AI_API_KEY");
    const base = (Deno.env.get("AI_BASE_URL") ?? (key ? "https://api.openai.com/v1" : "https://text.pollinations.ai/openai")).replace(/\/$/, "");
    const url = key ? `${base}/chat/completions` : base;
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 3500);
    const r = await fetch(url, {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
      body: JSON.stringify({ model: Deno.env.get("AI_MODEL") ?? (key ? "gpt-4o-mini" : "openai"), temperature: 0.7, max_tokens: 80, messages: [
        { role: "system", content: "You write quick chat replies. Reply ONLY with a JSON array of exactly 3 short, natural, friendly replies (max 6 words each, at most one emoji) that the user could send back to the message. No other text." },
        { role: "user", content: `${name}: ${text.slice(0, 300)}` },
      ] }),
    });
    clearTimeout(t);
    if (!r.ok) return fallback;
    const out = (await r.json())?.choices?.[0]?.message?.content ?? "";
    const m = String(out).match(/\[[\s\S]*\]/);
    const arr = m ? JSON.parse(m[0]) : [];
    const clean = arr.filter((x: unknown) => typeof x === "string" && x.trim()).map((x: string) => x.trim().slice(0, 40)).slice(0, 3);
    return clean.length ? clean : fallback;
  } catch { return fallback; }
}

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const same = (a: string, b: string) => { if (!a || a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const ok = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const input = await req.json().catch(() => ({})) as { id?: string; call?: string; group_msg?: string; test?: string; notification?: string; alert?: { user?: string; title?: string; body?: string; url?: string } };
    const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
    if (!raw) return ok({ skipped: "FCM_SERVICE_ACCOUNT not set" });
    const sa = JSON.parse(raw);
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    // Who may call: the database push triggers (they send the private push secret), or a signed-in user sending
    // a test push to their own phone. Anyone else is refused, so no one can spam or fake alerts to other people.
    const { data: sec } = await db.from("app_private").select("value").eq("key", "push_secret").maybeSingle();
    const fromDb = same(req.headers.get("x-push-secret") ?? "", String(sec?.value ?? ""));
    if (!fromDb) {
      if (typeof input.test !== "string") return ok({ error: "Unauthorized" }, 401);
      const h = req.headers.get("Authorization") ?? "";
      const anon = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: h } } });
      const { data: u } = h.startsWith("Bearer ") ? await anon.auth.getUser(h.slice(7)) : { data: { user: null } };
      if (!u?.user || u.user.id !== input.test) return ok({ error: "You can only send a test to yourself." }, 403);
    }
    const nameOf = async (uid: string) => {
      const { data } = await db.from("profiles").select("display_name,username").eq("user_id", uid).maybeSingle();
      return data?.display_name || data?.username || "Someone";
    };

    let targets: string[] = []; let build: ((tok: string) => Msg) | null = null;
    if (typeof input.id === "string") {
      // claim the message once so retries never double-notify
      const { data: msg } = await db.from("messages").update({ notified_at: new Date().toISOString() }).eq("id", input.id).is("notified_at", null).select("id,sender_id,receiver_id,content,media_type").maybeSingle();
      if (!msg) return ok({ skipped: "already sent or missing" });
      const name = await nameOf(msg.sender_id);
      const body = msg.media_type === "image" ? "📷 Photo" : msg.media_type === "video" ? "🎥 Video" : msg.media_type === "audio" ? "🎤 Voice message" : msg.media_type ? "Shared a post" : (msg.content || "").slice(0, 120);
      targets = [msg.receiver_id];
      const sg = JSON.stringify(await suggest(name, msg.media_type ? "" : (msg.content || "")));
      // Data-only so the app can draw the notification itself with a Reply box and the suggested replies.
      build = (tok) => ({ data: { type: "message", title: name, body, sender: msg.sender_id, tag: `dm-${msg.sender_id}`, suggestions: sg, tok }, android: { priority: "HIGH" } });
    } else if (typeof input.group_msg === "string") {
      const { data: gm } = await db.from("group_messages").select("id,group_id,sender_id,content,media_type").eq("id", input.group_msg).maybeSingle();
      if (!gm) return ok({ skipped: "missing" });
      const [{ data: g }, { data: mem }] = await Promise.all([
        db.from("chat_groups").select("name").eq("id", gm.group_id).maybeSingle(),
        db.from("chat_group_members").select("user_id").eq("group_id", gm.group_id),
      ]);
      const sender = await nameOf(gm.sender_id);
      targets = (mem ?? []).map((m: { user_id: string }) => m.user_id).filter((u: string) => u !== gm.sender_id);
      // Respect each member's muted groups and quiet hours (notification_prefs). If the check fails, send as before.
      const { data: wanted } = await db.rpc("push_filter", { _users: targets, _cat: "groups" });
      if (Array.isArray(wanted)) targets = wanted as string[];
      if (!targets.length) return ok({ skipped: "everyone muted" });
      const body = `${sender}: ${gm.media_type ? "📎 Media" : (gm.content || "").slice(0, 100)}`;
      const sg = JSON.stringify(await suggest(sender, gm.media_type ? "" : (gm.content || "")));
      build = (tok) => ({ data: { type: "group", title: g?.name ?? "Group", body, group: gm.group_id, tag: `grp-${gm.group_id}`, suggestions: sg, tok }, android: { priority: "HIGH" } });
    } else if (typeof input.call === "string") {
      const { data: c } = await db.from("call_invitations").select("id,caller_id,receiver_id,audio,status,created_at").eq("id", input.call).maybeSingle();
      if (!c || c.status !== "ringing") return ok({ skipped: "call not ringing" });
      const name = await nameOf(c.caller_id);
      targets = [c.receiver_id];
      build = (tok) => ({
        data: { type: "call", title: `Incoming ${c.audio ? "voice" : "video"} call`, body: `${name} is calling you`, tag: `call-${c.id}`, call_id: c.id, sender: c.caller_id, audio: c.audio ? "1" : "0", tok },
        android: { priority: "HIGH", ttl: "45s" },
      });
    } else if (typeof input.notification === "string" && fromDb) {
      // Likes, comments, follows, mentions…: the same alerts as the in-app Notifications page, delivered with the app closed.
      const { data: n } = await db.from("notifications").select("id,user_id,actor_id,type,post_id,reel_id,body").eq("id", input.notification).maybeSingle();
      if (!n || n.type === "message" || !n.actor_id || n.actor_id === n.user_id) return ok({ skipped: "not pushed" });
      const TEXT: Record<string, string> = {
        follow: "started following you", follow_request: "asked to follow you", follow_accept: "accepted your follow request",
        like: "liked your post", reel_like: "liked your reel", comment: "commented on your post", reel_comment: "commented on your reel",
        mention: "mentioned you", tag: "tagged you in a post", collab: "invited you to collaborate on a post", collab_accept: "accepted your collab invite",
      };
      const name = await nameOf(n.actor_id);
      const what = TEXT[n.type] ?? "sent you a notification";
      const extra = (n.type === "comment" || n.type === "reel_comment") && n.body ? `: ${String(n.body).slice(0, 100)}` : "";
      const url = n.type.startsWith("follow") ? `/profile/${n.actor_id}` : n.reel_id ? `/reels?r=${n.reel_id}` : "/notifications";
      targets = [n.user_id];
      // one notification per post and kind, so a burst of likes updates a single line instead of stacking up
      const tag = `act-${n.type}-${n.post_id ?? n.reel_id ?? n.actor_id}`;
      build = (tok) => ({ data: { type: "activity", title: "Primegram", body: `${name} ${what}${extra}`, url, tag, tok }, android: { priority: "HIGH" } });
    } else if (input.alert && typeof input.alert.user === "string" && fromDb) {
      // Other alerts from the database (wallet top-ups and money received).
      const a = input.alert;
      targets = [a.user!];
      build = (tok) => ({ data: { type: "activity", title: String(a.title ?? "Primegram").slice(0, 80), body: String(a.body ?? "").slice(0, 160), url: String(a.url ?? "/"), tag: `alert-${Date.now()}`, tok }, android: { priority: "HIGH" } });
    } else if (typeof input.test === "string") {
      targets = [input.test];
      build = (tok) => ({ data: { type: "message", title: "Primegram", body: "Test notification ✅", tag: "test", suggestions: JSON.stringify(["Nice!", "Got it", "👍"]), tok }, android: { priority: "HIGH" } });
    } else return ok({ error: "nothing to send" }, 400);

    const { data: tokens } = await db.from("push_tokens").select("token").in("user_id", targets);
    if (!tokens?.length) return ok({ skipped: "no devices" });
    const at = await accessToken(sa);
    let sent = 0; const errors: string[] = [];
    for (const t of tokens) {
      const message = { ...build!(t.token), token: t.token };
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
        method: "POST", headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" }, body: JSON.stringify({ message }),
      });
      if (r.ok) sent++;
      else {
        const txt = await r.text(); errors.push(`${r.status} ${txt.slice(0, 300)}`);
        if (txt.includes("UNREGISTERED") || txt.includes("NOT_FOUND")) await db.from("push_tokens").delete().eq("token", t.token);
      }
    }
    return ok({ sent, errors });
  } catch (e) {
    return ok({ error: e instanceof Error ? e.message : "error" }, 500);
  }
});
