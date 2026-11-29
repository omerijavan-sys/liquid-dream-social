import { useEffect, useRef, useState } from "react";
import { Loader2, Send, Sparkles, X } from "lucide-react";
import AuroraAura from "@/components/AuroraAura";
import { askAurora, translateText } from "@/services/auroraChatAi";

type ReelLike = { id: string; caption?: string | null; music_title?: string | null; music_artist?: string | null; thumbnail_url?: string | null; profile?: { display_name?: string | null } | null };

/** The frame on screen right now (if the video allows it), otherwise the reel's cover, as a small JPEG for the AI to look at. */
async function frameOf(video: HTMLVideoElement | null, cover?: string | null): Promise<string | null> {
  const draw = (src: CanvasImageSource, w: number, h: number) => {
    const k = Math.min(1, 640 / Math.max(w, h));
    const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
    c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.75); // throws if the video is cross-origin without CORS
  };
  try { if (video && video.videoWidth) return draw(video, video.videoWidth, video.videoHeight); } catch { /* fall back to the cover */ }
  if (!cover) return null;
  try { const bmp = await createImageBitmap(await (await fetch(cover, { mode: "cors" })).blob()); return draw(bmp, bmp.width, bmp.height); } catch { return null; }
}

const context = (r: ReelLike) => [
  `Creator: ${r.profile?.display_name || "unknown"}`,
  r.caption ? `Caption: ${r.caption}` : "No caption.",
  r.music_title ? `Sound: ${r.music_title}${r.music_artist ? ` by ${r.music_artist}` : ""}` : "",
].filter(Boolean).join("\n");

const cache = new Map<string, string>();
const tidy = (raw: string, n: number) => raw.split("\n").map((s) => s.replace(/^[-*\d.)\s"]+|"$/g, "").trim()).filter(Boolean).slice(0, n);

/**
 * Aurora on a reel: explains what you're watching (looking at the actual frame), translates the caption,
 * suggests comments, finds similar reels and answers any question about it.
 */
const ReelAurora = ({ reel, video, onClose, onComment, onSearch }: {
  reel: ReelLike; video: HTMLVideoElement | null; onClose: () => void;
  onComment: (text: string) => void; onSearch: (q: string) => void;
}) => {
  const [answer, setAnswer] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [comments, setComments] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const frame = useRef<Promise<string | null> | null>(null);
  const seeFrame = () => (frame.current ??= frameOf(video, reel.thumbnail_url));

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) { setAnswer((e as Error).message || "Aurora couldn't answer just now."); }
    setBusy(null);
  };

  const explain = () => run("explain", async () => {
    const hit = cache.get(`x:${reel.id}`); if (hit) { setAnswer(hit); return; }
    const t = await askAurora("You are looking at a frame from a short video (reel) on Primegram. In 2-3 friendly sentences, say what the reel is about and anything interesting in it (people, place, activity, text on screen, the vibe). Use the caption and sound for context. Do not guess anyone's identity from their face.", context(reel), (await seeFrame()) ?? undefined);
    cache.set(`x:${reel.id}`, t); setAnswer(t);
  });
  const ask = (question: string) => run("ask", async () => {
    setAnswer(await askAurora(`Answer this question about the reel in 1-3 short sentences: "${question}". Look at the frame and use the caption and sound. If you can't tell from what you see, say so. Do not identify real people from their faces.`, context(reel), (await seeFrame()) ?? undefined));
  });
  const translate = () => run("translate", async () => {
    setAnswer(await translateText(reel.caption || "", "English (if it is already English, translate it into Swahili)"));
  });
  const suggest = () => run("comment", async () => {
    setComments(tidy(await askAurora("Suggest 3 short, friendly, specific comments someone could post on this reel (a few words each, an emoji is fine, English or Sheng to match the caption). One per line, no numbering.", context(reel), (await seeFrame()) ?? undefined), 3));
  });
  const similar = () => run("similar", async () => {
    const k = tidy(await askAurora("Give 2-4 search words that would find similar reels (the topic, activity or vibe). Output them on one line separated by spaces, nothing else.", context(reel), (await seeFrame()) ?? undefined), 1)[0];
    onSearch((k || reel.caption || "").replace(/[#,]/g, " ").trim().slice(0, 60));
  });

  useEffect(() => { void explain(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const chip = "rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-semibold text-white active:bg-white/20 disabled:opacity-50";
  return (
    <div className="fixed inset-0 z-[96] flex items-end bg-black/40" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="w-full rounded-t-3xl border-t border-white/15 bg-[#0d0f1a]/80 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-white shadow-[0_-10px_40px_rgba(124,58,237,.25)] backdrop-blur-2xl">
        <div className="mb-3 flex items-center gap-3">
          <AuroraAura size={40} state={busy ? "thinking" : "idle"} />
          <div className="min-w-0 flex-1"><p className="text-sm font-bold">Ask Aurora about this reel</p><p className="truncate text-[11px] text-white/60">{reel.profile?.display_name || "Reel"}{reel.caption ? ` · ${reel.caption}` : ""}</p></div>
          <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 active:bg-white/10"><X className="h-5 w-5" /></button>
        </div>

        <div className="min-h-[3.5rem] rounded-2xl border border-white/10 bg-white/[0.06] p-3 text-sm leading-relaxed">
          {busy && busy !== "comment" && busy !== "similar" ? <span className="flex items-center gap-2 text-white/70"><Loader2 className="h-4 w-4 animate-spin" /> Aurora is watching…</span> : answer ?? <span className="text-white/50">Ask anything about what you're watching.</span>}
        </div>

        {comments.length > 0 && (
          <div className="mt-2 flex flex-col gap-1.5">
            {comments.map((c) => <button key={c} onClick={() => onComment(c)} className="rounded-xl bg-violet-500/20 px-3 py-2 text-left text-sm active:bg-violet-500/30">💬 {c}</button>)}
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          <button className={chip} disabled={!!busy} onClick={() => void explain()}><Sparkles className="mr-1 inline h-3.5 w-3.5" />What's this?</button>
          {reel.caption && reel.caption.trim().length > 2 && <button className={chip} disabled={!!busy} onClick={() => void translate()}>Translate caption</button>}
          <button className={chip} disabled={!!busy} onClick={() => void suggest()}>{busy === "comment" ? "Thinking…" : "Comment ideas"}</button>
          <button className={chip} disabled={!!busy} onClick={() => void similar()}>{busy === "similar" ? "Finding…" : "More like this"}</button>
          {reel.music_title && <button className={chip} disabled={!!busy} onClick={() => void ask(`What is the song "${reel.music_title}" and what kind of music is it?`)}>About the sound</button>}
        </div>

        <form className="mt-3 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (q.trim() && !busy) { void ask(q.trim()); setQ(""); } }}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about this reel…" className="flex-1 rounded-full border border-white/10 bg-white/10 px-4 py-2.5 text-sm text-white outline-none placeholder:text-white/40" />
          <button type="submit" disabled={!q.trim() || !!busy} aria-label="Ask" className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-500 disabled:opacity-40"><Send className="h-4 w-4" /></button>
        </form>
      </div>
    </div>
  );
};
export default ReelAurora;
