import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

/**
 * Translation for PrimeGram.
 *  - { lang, texts }            app phrases → the chosen language. Works signed out too (the sign-in screens are translated).
 *  - { lang, kind, id }         a reel's or video post's speech → timed lines in the chosen language, for the voice dub.
 * Everything is cached in ui_translations / media_dubs, so each phrase or video is translated once per language.
 * Uses the same free-first providers as Aurora: Groq, then Gemini, then your own key, then Pollinations.
 * Deploy with verify_jwt = false: signed-out screens have no session. Videos need a signed-in person (checked here).
 */
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });

const LANG = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/;
const MAX_TEXTS = 80, MAX_CHARS = 600, MAX_VIDEO_BYTES = 25 * 1024 * 1024;
type Caption = { start: number; end: number; text: string };

type Cand = { url: string; headers: Record<string, string>; model: string; extra?: Record<string, unknown> };
const bearer = (k: string) => ({ "Content-Type": "application/json", Authorization: `Bearer ${k}` });
function candidates(): Cand[] {
  const groq = Deno.env.get("GROQ_API_KEY"), gem = Deno.env.get("GEMINI_API_KEY"), own = Deno.env.get("AI_API_KEY");
  const out: (Cand | null)[] = [
    groq ? { url: "https://api.groq.com/openai/v1/chat/completions", headers: bearer(groq), model: Deno.env.get("GROQ_MODEL") ?? "openai/gpt-oss-120b", extra: { reasoning_effort: "low", include_reasoning: false } } : null,
    gem ? { url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", headers: bearer(gem), model: Deno.env.get("GEMINI_MODEL") ?? "gemini-flash-lite-latest", extra: { reasoning_effort: "low" } } : null,
    own ? { url: `${(Deno.env.get("AI_BASE_URL") ?? "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`, headers: bearer(own), model: Deno.env.get("AI_MODEL") ?? "gpt-4o-mini" } : null,
    { url: "https://text.pollinations.ai/openai", headers: { "Content-Type": "application/json" }, model: "openai-fast" },
  ];
  return out.filter((c): c is Cand => !!c);
}

const langName = (code: string) => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(code) ?? code; } catch { return code; } };

/** Translates a list of strings, keeping order. Throws if no provider gives back a usable list. */
async function translateList(items: string[], lang: string, what: "app" | "speech"): Promise<string[]> {
  const name = langName(lang);
  const system = what === "app"
    ? `You translate the user interface of PrimeGram, a social media app, into ${name} (${lang}). Translate each string naturally and briefly, as a native app in ${name} would word its buttons and labels. Keep unchanged: numbers, emoji, @usernames, #hashtags, links, and the names PrimeGram, Primegram, Aurora, Reels, Premium, Pro, Max, Ultra, Blend, M-Pesa, Paystack. Keep any leading or trailing punctuation and symbols such as • · … : ! ?. If a string is already in ${name} or is not words, return it unchanged.`
    : `You translate the spoken lines of a short video into ${name} (${lang}) so they can be read aloud as a dub. Translate each line naturally, as people speak, keeping the meaning and roughly the same length so it fits the same time. Keep names, numbers and @usernames.`;
  const user = `Return JSON {"t": [...]} with exactly ${items.length} strings, in the same order.\n${JSON.stringify(items)}`;
  let lastErr = "no provider";
  for (const c of candidates()) {
    try {
      const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 25000);
      const r = await fetch(c.url, { method: "POST", headers: c.headers, signal: ctrl.signal, body: JSON.stringify({ model: c.model, temperature: 0.2, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }], ...(c.extra ?? {}) }) });
      clearTimeout(timer);
      if (!r.ok) { lastErr = `${c.model} ${r.status}`; continue; }
      const raw = String((await r.json())?.choices?.[0]?.message?.content ?? "");
      const parsed = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1));
      const t = Array.isArray(parsed?.t) ? parsed.t : Array.isArray(parsed) ? parsed : null;
      if (t && t.length === items.length && t.every((x: unknown) => typeof x === "string")) return t.map((x: string, i: number) => x.trim() || items[i]);
      lastErr = `${c.model} gave ${t?.length ?? "no"} items`;
    } catch (e) { lastErr = `${c.model} ${e instanceof Error ? e.message : e}`; }
  }
  throw new Error(lastErr);
}

const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

const GHOSTS = /^(thank you\.?|thanks for watching!?|you|bye\.?|\.+|subtitles by .*)$/i;
/** Timed speech lines from a video file, through Groq's Whisper (the same model the app uses for reel captions). */
async function transcribe(videoUrl: string): Promise<{ captions: Caption[]; lang?: string } | { error: string; status: number }> {
  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) return { error: "Voice translation isn't set up.", status: 500 };
  const head = await fetch(videoUrl, { method: "HEAD" }).catch(() => null);
  const size = Number(head?.headers.get("content-length") ?? 0);
  if (size > MAX_VIDEO_BYTES) return { error: "This video is too long to translate.", status: 413 };
  const file = await fetch(videoUrl);
  if (!file.ok) return { error: "Couldn't open this video.", status: 502 };
  const blob = await file.blob();
  if (blob.size > MAX_VIDEO_BYTES) return { error: "This video is too long to translate.", status: 413 };
  const form = new FormData();
  form.append("file", blob, `video.${blob.type.includes("webm") ? "webm" : "mp4"}`);
  form.append("model", "whisper-large-v3-turbo");
  form.append("response_format", "verbose_json");
  form.append("temperature", "0");
  const r = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: form });
  if (!r.ok) { console.error("dub stt", r.status, (await r.text()).slice(0, 200)); return { error: r.status === 429 ? "Translation is busy. Try again in a moment." : "Couldn't hear the speech in this video.", status: r.status === 429 ? 429 : 502 }; }
  const body = await r.json();
  const captions = (Array.isArray(body.segments) ? body.segments : [])
    .filter((g: { no_speech_prob?: number; text?: string }) => (g.no_speech_prob ?? 0) <= 0.6 && String(g.text ?? "").trim() && !GHOSTS.test(String(g.text).trim()))
    .map((g: { start: number; end: number; text: string }) => ({ start: Number(g.start) || 0, end: Number(g.end) || 0, text: String(g.text).trim().slice(0, 300) }));
  return { captions, lang: typeof body.language === "string" ? body.language : undefined };
}

const asCaptions = (raw: unknown): Caption[] => (Array.isArray(raw) ? raw : [])
  .map((c) => ({ start: Number(c?.start), end: Number(c?.end), text: String(c?.text ?? "").trim() }))
  .filter((c) => Number.isFinite(c.start) && Number.isFinite(c.end) && c.end >= c.start && c.text)
  .slice(0, 600);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST" }, 405);
  try {
    const body = await req.json().catch(() => null) as { lang?: string; texts?: unknown; kind?: string; id?: string } | null;
    const lang = String(body?.lang ?? "");
    if (!LANG.test(lang)) return json({ error: "Pick a language" }, 400);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // ---------- app phrases ----------
    if (Array.isArray(body?.texts)) {
      const texts = [...new Set((body!.texts as unknown[]).filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter((t) => t && t.length <= MAX_CHARS))].slice(0, MAX_TEXTS);
      if (!texts.length) return json({ translations: {} });
      const hashes = await Promise.all(texts.map(sha256));
      const { data: have } = await admin.from("ui_translations").select("src_hash, out").eq("lang", lang).in("src_hash", hashes);
      const found = new Map((have ?? []).map((r) => [r.src_hash as string, r.out as string]));
      const missing = texts.filter((_, i) => !found.has(hashes[i]));
      if (missing.length) {
        const outs = await translateList(missing, lang, "app");
        const rows = await Promise.all(missing.map(async (src, i) => ({ lang, src_hash: await sha256(src), src, out: outs[i].slice(0, 1200) })));
        rows.forEach((r) => found.set(r.src_hash, r.out));
        const { error } = await admin.from("ui_translations").upsert(rows, { onConflict: "lang,src_hash", ignoreDuplicates: true });
        if (error) console.error("save phrases", error.message);
      }
      return json({ translations: Object.fromEntries(texts.map((t, i) => [t, found.get(hashes[i]) ?? t])) });
    }

    // ---------- a video's voice ----------
    const kind = body?.kind === "post" ? "post" : body?.kind === "reel" ? "reel" : null;
    const id = String(body?.id ?? "");
    if (!kind || !/^[0-9a-f-]{36}$/i.test(id)) return json({ error: "Which video?" }, 400);
    const auth = req.headers.get("Authorization") ?? "";
    const viewer = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: who } = await viewer.auth.getUser(auth.replace(/^Bearer /, ""));
    if (!who?.user) return json({ error: "Sign in to translate videos" }, 401);

    const { data: cached } = await admin.from("media_dubs").select("captions, source_lang").eq("kind", kind).eq("media_id", id).eq("lang", lang).maybeSingle();
    // The viewer must be allowed to see the video: read it with their own session so the normal rules apply.
    const { data: media } = kind === "reel"
      ? await viewer.from("reels").select("video_url, captions").eq("id", id).maybeSingle()
      : await viewer.from("posts").select("media_url, media_type").eq("id", id).maybeSingle();
    if (!media) return json({ error: "Video not found" }, 404);
    if (cached) return json({ captions: asCaptions(cached.captions), source_lang: cached.source_lang });

    const m = media as { video_url?: string; captions?: unknown; media_url?: string; media_type?: string };
    let source = asCaptions(m.captions);
    let sourceLang: string | undefined;
    if (!source.length) {
      const url = kind === "reel" ? m.video_url : m.media_type === "video" ? m.media_url : undefined;
      if (!url) return json({ error: "This post has no video" }, 400);
      const heard = await transcribe(url);
      if ("error" in heard) return json({ error: heard.error }, heard.status);
      source = heard.captions; sourceLang = heard.lang;
    }
    let captions: Caption[] = [];
    if (source.length) {
      const outs: string[] = [];
      for (let i = 0; i < source.length; i += MAX_TEXTS) outs.push(...await translateList(source.slice(i, i + MAX_TEXTS).map((c) => c.text), lang, "speech"));
      captions = source.map((c, i) => ({ start: c.start, end: c.end, text: (outs[i] ?? c.text).slice(0, 300) }));
    }
    const { error } = await admin.from("media_dubs").upsert({ kind, media_id: id, lang, captions, source_lang: sourceLang ?? null }, { onConflict: "kind,media_id,lang" });
    if (error) console.error("save dub", error.message);
    return json({ captions, source_lang: sourceLang ?? null });
  } catch (e) {
    console.error("translate error", e);
    return json({ error: "Couldn't translate right now." }, 502);
  }
});
