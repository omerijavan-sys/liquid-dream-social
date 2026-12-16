import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Speech-to-text for browsers whose built-in recognition doesn't work (Brave, Firefox, offline Google service).
 * The app records one spoken request and posts the audio here; Groq's free Whisper model transcribes it.
 */
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-want-segments",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
const hits = new Map<string, number[]>();
const tooMany = (id: string) => { const now = Date.now(); const a = (hits.get(id) ?? []).filter((t) => now - t < 60000); a.push(now); hits.set(id, a); return a.length > 30; };
// Whisper sometimes "hears" these in near-silence
const GHOSTS = /^(thank you\.?|thanks for watching!?|you|bye\.?|\.+|subtitles by .*)$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const auth = req.headers.get("Authorization") ?? "";
    if (!auth.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    let uid: string | undefined;
    try { uid = (await sb.auth.getClaims(auth.slice(7))).data?.claims?.sub as string | undefined; } catch (_) { /* fall back */ }
    if (!uid) uid = (await sb.auth.getUser(auth.slice(7))).data.user?.id;
    if (!uid) return json({ error: "Unauthorized" }, 401);
    if (tooMany(uid)) return json({ error: "Too many voice requests. Wait a few seconds." }, 429);

    const key = Deno.env.get("GROQ_API_KEY");
    if (!key) return json({ error: "Voice transcription isn't set up." }, 500);
    const audio = await req.arrayBuffer();
    if (audio.byteLength < 800) return json({ text: "" });
    if (audio.byteLength > 8_000_000) return json({ error: "That recording is too long." }, 413);
    const type = (req.headers.get("Content-Type") ?? "audio/webm").split(";")[0];
    const ext = type.includes("mp4") || type.includes("m4a") ? "m4a" : type.includes("ogg") ? "ogg" : type.includes("wav") ? "wav" : "webm";

    const form = new FormData();
    form.append("file", new Blob([audio], { type }), `speech.${ext}`);
    form.append("model", "whisper-large-v3-turbo");
    // Reel captions ask for timed lines (x-want-segments); everything else still gets plain text.
    const wantSegments = req.headers.get("x-want-segments") === "1";
    form.append("response_format", wantSegments ? "verbose_json" : "json");
    form.append("temperature", "0");
    const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
    if (!r.ok) {
      console.error("stt failed", r.status, (await r.text()).slice(0, 200));
      return json({ error: r.status === 429 ? "Voice is busy. Try again in a moment." : "Couldn't understand the audio." }, r.status === 429 ? 429 : 502);
    }
    const body = await r.json();
    const text = String(body.text ?? "").trim();
    if (wantSegments) {
      const segments = (Array.isArray(body.segments) ? body.segments : [])
        .map((g: { start?: number; end?: number; text?: string; no_speech_prob?: number }) => ({ start: g.start, end: g.end, text: String(g.text ?? "").trim(), quiet: (g.no_speech_prob ?? 0) > 0.6 }))
        .filter((g: { text: string; quiet: boolean }) => g.text && !g.quiet && !GHOSTS.test(g.text))
        .map(({ start, end, text }: { start?: number; end?: number; text: string }) => ({ start, end, text }));
      return json({ text: GHOSTS.test(text) ? "" : text, segments });
    }
    return json({ text: GHOSTS.test(text) ? "" : text });
  } catch (e) {
    console.error("stt error", e);
    return json({ error: "Voice transcription failed." }, 500);
  }
});
