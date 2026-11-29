import { authHeader } from "@/utils/authFetch";

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/prime-ai-chat`;

/** One-shot Aurora call (no web search, no actions): returns the full text. */
export async function askAurora(instruction: string, transcript = ""): Promise<string> {
  const r = await fetch(CHAT_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: await authHeader() },
    body: JSON.stringify({ mode: "tool", messages: [{ role: "user", content: transcript ? `${instruction}\n\n---\n${transcript}` : instruction }] }),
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
