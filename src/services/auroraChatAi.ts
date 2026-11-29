import { authHeader } from "@/utils/authFetch";

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/prime-ai-chat`;

/** One-shot Aurora call (no web search, no actions): returns the full text. */
export async function askAurora(instruction: string, transcript = "", imageDataUrl?: string): Promise<string> {
  const text = transcript ? `${instruction}\n\n---\n${transcript}` : instruction;
  // with a picture the server routes to a vision model
  const content = imageDataUrl ? [{ type: "text", text }, { type: "image_url", image_url: { url: imageDataUrl } }] : text;
  const r = await fetch(CHAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: await authHeader() },
    body: JSON.stringify({ mode: "tool", messages: [{ role: "user", content }] }),
  });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Aurora is unavailable right now.");
  const reader = r.body!.getReader(); const dec = new TextDecoder(); let buf = "", out = "";
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    buf += dec.decode(value, { stream: true });
    let i: number;
    while ((i = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line.startsWith("data: ") || line.slice(6) === "[DONE]") continue;
      try { out += JSON.parse(line.slice(6)).choices?.[0]?.delta?.content ?? ""; } catch { /* partial */ }
    }
  }
  return out.trim();
}

export type ChatLine = { mine: boolean; text: string };
export const toTranscript = (lines: ChatLine[], otherName: string) =>
  lines.slice(-30).map((l) => `${l.mine ? "Me" : otherName}: ${l.text}`).join("\n");

export async function smartReplies(lines: ChatLine[], otherName: string): Promise<string[]> {
  const raw = await askAurora(
    "Suggest 3 short, natural replies I could send next in this chat, matching its language and tone (English, Swahili or Sheng as used). Output only the 3 replies, one per line, no numbering, no quotes.",
    toTranscript(lines, otherName),
  );
  return raw.split("\n").map((s) => s.replace(/^[-*\d.)\s"]+|"$/g, "").trim()).filter(Boolean).slice(0, 3);
}
export const summarizeChat = (lines: ChatLine[], otherName: string) =>
  askAurora("Summarize this conversation in 2-4 short bullet-free sentences. Mention any plans, times or decisions.", toTranscript(lines, otherName));
export const translateText = (text: string, to: string) =>
  askAurora(`Translate the following message into ${to}. Output only the translation.`, text);

/** A small JPEG data URL of a photo, or of a frame from a video, for the AI to look at (keeps uploads tiny). */
export async function previewForAI(file: File, max = 768): Promise<string | null> {
  try {
    let src: CanvasImageSource; let w: number; let h: number;
    if (file.type.startsWith("video/")) {
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = URL.createObjectURL(file);
      await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error("video")); setTimeout(() => rej(new Error("timeout")), 8000); });
      v.currentTime = Math.min(1, (v.duration || 2) / 3);
      await new Promise<void>((res) => { v.onseeked = () => res(); setTimeout(res, 1500); });
      src = v; w = v.videoWidth; h = v.videoHeight;
    } else if (file.type.startsWith("image/")) {
      const bmp = await createImageBitmap(file); src = bmp; w = bmp.width; h = bmp.height;
    } else return null;
    const k = Math.min(1, max / Math.max(w, h));
    const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d")?.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.8);
  } catch { return null; }
}

const lines = (raw: string, n: number) => raw.split("\n").map((s) => s.replace(/^[-*\d.)\s"]+|"$/g, "").trim()).filter(Boolean).slice(0, n);

/** Captions written by looking at the actual photo/video frame. */
export async function aiCaptions(o: { file?: File | null; hint?: string; music?: string | null }): Promise<string[]> {
  const img = o.file ? await previewForAI(o.file) : null;
  const raw = await askAurora(
    `Write 3 different short, catchy social media captions for this ${o.file?.type.startsWith("video/") ? "video" : o.file ? "photo" : "post"}${o.music ? ` (song: "${o.music}")` : ""}. ` +
    `${img ? "Base them on what you see in the picture. " : ""}${o.hint ? `The poster's idea: "${o.hint}". ` : ""}` +
    "Each under 15 words, 1-2 emojis, then 2-3 relevant hashtags (one may be Kenyan if it fits). Kenyan audience: English, light Sheng welcome. Output only the 3 captions, one per line.",
    "", img ?? undefined);
  return lines(raw, 3);
}

/** Rewrites a caption the user typed: clearer, catchier, same meaning, with hashtags. */
export const polishCaption = async (text: string) => (await askAurora(
  "Improve this social media caption: keep the meaning and the language (English/Swahili/Sheng as written), make it catchier and clear, under 25 words, add 2-3 fitting hashtags. Output only the new caption.", text)).replace(/^"|"$/g, "");

/** Short profile bio options from a few words about the person. */
export async function aiBios(about: string, name: string): Promise<string[]> {
  const raw = await askAurora(`Write 3 different short Instagram-style bios (max 80 characters each, 1-2 emojis) for ${name || "this person"}. About them: "${about || "creative person on Primegram"}". Output only the 3 bios, one per line.`);
  return lines(raw, 3);
}

/** Speech to text (Whisper on Primegram's server), e.g. for voice notes. */
export async function transcribe(audio: Blob): Promise<string> {
  const r = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/aurora-stt`, {
    method: "POST", headers: { "Content-Type": audio.type || "audio/webm", Authorization: await authHeader() }, body: audio,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "Couldn't transcribe");
  return String(j.text ?? "").trim();
}

/**
 * Gentle safety check before something is posted: returns a short reason if the text looks like harassment, hate,
 * threats, sexual content about minors or a scam; null when fine (or if the check can't run in time).
 */
export async function safetyNote(text: string): Promise<string | null> {
  const t = text.trim();
  if (t.length < 4) return null;
  try {
    const raw = await Promise.race([
      askAurora("You are a content safety checker for a social app in Kenya. Reply with exactly OK if the text is fine. Otherwise reply WARN: and a reason of at most 10 words. Only warn for harassment or bullying, hate speech (including tribal), threats, sexual content involving minors, or scams. Swearing, jokes, slang and strong opinions are fine.", t),
      new Promise<string>((res) => setTimeout(() => res("OK"), 4000)),
    ]);
    const m = raw.trim().match(/^WARN:?\s*(.+)/i);
    return m ? m[1].slice(0, 120) : null;
  } catch { return null; }
}
