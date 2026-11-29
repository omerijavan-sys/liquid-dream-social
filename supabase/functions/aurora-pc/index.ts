// Aurora PC control. The Primegram app queues commands (aurora_commands); a small helper running on the user's PC
// long-polls here with its pairing token, runs the command and reports back.
//   pair   (user JWT)  -> creates a device and returns its token once
//   poll   (token)     -> waits up to ~22s for pending commands for this device
//   result (token)     -> reports the outcome of a command
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });
const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const action = String(body.action ?? "");
  try {
    if (action === "pair") {
      const auth = req.headers.get("Authorization") ?? "";
      const { data: u } = await createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } }).auth.getUser(auth.replace("Bearer ", ""));
      if (!u?.user) return json({ error: "Not signed in" }, 401);
      const { count } = await db.from("aurora_devices").select("id", { count: "exact", head: true }).eq("user_id", u.user.id);
      if ((count ?? 0) >= 5) return json({ error: "You already have 5 computers connected. Remove one first." }, 400);
      const raw = new Uint8Array(24); crypto.getRandomValues(raw);
      const token = "apc_" + hex(raw.buffer);
      const name = String(body.name ?? "My PC").replace(/[^\w .-]/g, "").slice(0, 40) || "My PC";
      const { data, error } = await db.from("aurora_devices").insert({ user_id: u.user.id, name, token_hash: await sha256(token) }).select("id").single();
      if (error) return json({ error: error.message }, 500);
      return json({ token, device_id: data.id });
    }

    const token = String(body.token ?? "");
    if (!token.startsWith("apc_") || token.length < 20) return json({ error: "bad token" }, 401);
    const { data: dev } = await db.from("aurora_devices").select("id,user_id").eq("token_hash", await sha256(token)).maybeSingle();
    if (!dev) return json({ error: "unknown device" }, 401);

    if (action === "poll") {
      const end = Date.now() + 22000;
      await db.from("aurora_devices").update({ last_seen: new Date().toISOString() }).eq("id", dev.id);
      while (Date.now() < end) {
        const { data: cmds } = await db.from("aurora_commands").select("id,cmd").eq("device_id", dev.id).eq("status", "pending").order("created_at").limit(5);
        if (cmds?.length) {
          await db.from("aurora_commands").update({ status: "running", updated_at: new Date().toISOString() }).in("id", cmds.map((c) => c.id));
          return json({ commands: cmds });
        }
        await sleep(1000);
      }
      return json({ commands: [] });
    }

    if (action === "result") {
      const ok = body.ok !== false;
      await db.from("aurora_commands").update({ status: ok ? "done" : "error", result: String(body.result ?? "").slice(0, 300), updated_at: new Date().toISOString() }).eq("id", String(body.id)).eq("device_id", dev.id);
      return json({ ok: true });
    }
    return json({ error: "unknown action" }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "error" }, 500);
  }
});
