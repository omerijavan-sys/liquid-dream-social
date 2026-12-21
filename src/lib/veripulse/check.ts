// VeriPulse AI check for new posts and reels, run on the poster's phone after the post is up.
// VeriPulse has no server API for this, so Primegram X runs VeriPulse's own two checks here:
//  1. AI-tool tags in the ORIGINAL file (before our compression strips metadata): Midjourney, DALL·E, C2PA/IPTC
//     "made by AI", Stable Diffusion settings, and so on. Ported from VeriPulse's markers.ts.
//  2. VeriPulse's AI-image model (a still frame for videos).
// The result is saved once through set_ai_check(); posts show "AI content" or "Verified by VeriPulse".
// It never blocks or delays posting, and any failure just means no label.
import { supabase } from "@/integrations/supabase/client";
import { dataSaverOn } from "@/lib/dataSaver";
import { metadataText, scanMarkers } from "./markers";

export type AiVerdict = "ai" | "clear" | "unsure";
export interface AiCheck { verdict: AiVerdict; score: number | null }

/** VeriPulse treats >= 0.85 as strong AI evidence; we only say "Verified" when the model is fairly sure it's not AI. */
export const AI_AT = 0.85;
export const CLEAR_BELOW = 0.35;
const MAX_FILES = 10;
const MODEL_USED = "pg_veripulse_model";

/** AI-tool tags in the file's metadata. Only text inside readable runs counts, so random bytes can't match. */
export async function aiTagsIn(file: Blob): Promise<string[]> {
  const HEAD = 1024 * 1024, TAIL = 256 * 1024;
  const parts = file.size <= HEAD + TAIL ? [file] : [file.slice(0, HEAD), file.slice(file.size - TAIL)];
  const bytes = await Promise.all(parts.map(async (p) => new Uint8Array(await p.arrayBuffer())));
  const text = bytes.map((b) => metadataText(b)).join("\n");
  const readable = (text.match(/[\x20-\x7e]{16,}/g) ?? []).join("\n");
  return scanMarkers(readable).filter((m) => m.kind === "ai").map((m) => m.label);
}

/** A JPEG still from about a second into a video, for the image model. */
async function videoFrame(file: Blob): Promise<Blob | null> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  v.muted = true; v.playsInline = true; v.preload = "auto"; v.src = url;
  try {
    await new Promise<void>((ok, bad) => { v.onloadedmetadata = () => ok(); v.onerror = () => bad(new Error("video")); setTimeout(() => bad(new Error("timeout")), 15000); });
    const at = Number.isFinite(v.duration) && v.duration > 0 ? Math.min(1, v.duration / 2) : 0;
    await new Promise<void>((ok, bad) => { v.onseeked = () => ok(); v.onerror = () => bad(new Error("seek")); setTimeout(() => bad(new Error("timeout")), 15000); v.currentTime = at; });
    if (!v.videoWidth || !v.videoHeight) return null;
    const scale = Math.min(1, 1024 / Math.max(v.videoWidth, v.videoHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale); c.height = Math.round(v.videoHeight * scale);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.92));
  } catch {
    return null;
  } finally {
    v.removeAttribute("src"); v.load(); URL.revokeObjectURL(url);
  }
}

// One worker at a time, closed again after a minute of no use so the model doesn't sit in memory.
let worker: Worker | null = null;
let idle: ReturnType<typeof setTimeout> | null = null;
let nextId = 1;
const waiting = new Map<number, (p: number | null) => void>();

function getWorker(): Worker {
  if (idle) { clearTimeout(idle); idle = null; }
  if (worker) return worker;
  worker = new Worker(new URL("./model.worker.ts", import.meta.url), { type: "module" });
  worker.onmessage = (e: MessageEvent<{ id: number; probabilityAi?: number }>) => {
    const done = waiting.get(e.data.id);
    waiting.delete(e.data.id);
    done?.(typeof e.data.probabilityAi === "number" ? e.data.probabilityAi : null);
  };
  worker.onerror = () => { waiting.forEach((done) => done(null)); waiting.clear(); worker?.terminate(); worker = null; };
  return worker;
}

function releaseSoon() {
  if (idle) clearTimeout(idle);
  idle = setTimeout(() => { if (!waiting.size) { worker?.terminate(); worker = null; } }, 60000);
}

/** VeriPulse model's probability that an image is AI-made, or null if it couldn't run. */
async function modelScore(image: Blob): Promise<number | null> {
  try {
    const w = getWorker();
    const id = nextId++;
    const p = await new Promise<number | null>((resolve) => {
      waiting.set(id, resolve);
      // First run downloads the model, which can take a while on mobile data.
      setTimeout(() => { if (waiting.delete(id)) resolve(null); }, 5 * 60000);
      w.postMessage({ id, image });
    });
    if (p !== null) { try { localStorage.setItem(MODEL_USED, "1"); } catch { /* private mode */ } }
    return p;
  } catch {
    return null;
  } finally {
    releaseSoon();
  }
}

const modelAllowed = () => {
  // Data saver: skip the first model download (about 30 MB); once it's cached it costs nothing to run.
  try { return !dataSaverOn() || localStorage.getItem(MODEL_USED) === "1"; } catch { return !dataSaverOn(); }
};

/** Runs VeriPulse's checks on the original photos and videos. Null means "no label". */
export async function runVeriPulse(files: File[]): Promise<AiCheck | null> {
  const media = files.filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/")).slice(0, MAX_FILES);
  if (!media.length) return null;
  let tagged = false;
  for (const f of media) {
    try { if ((await aiTagsIn(f)).length) { tagged = true; break; } } catch { /* unreadable: move on */ }
  }
  if (tagged) return { verdict: "ai", score: null };
  if (!modelAllowed()) return null;
  const scores: number[] = [];
  for (const f of media) {
    const image = f.type.startsWith("video/") ? await videoFrame(f) : f;
    const p = image ? await modelScore(image) : null;
    if (p === null) return null; // a slide we couldn't check: don't vouch for the post
    scores.push(p);
    if (p >= AI_AT) break;
  }
  const top = Math.max(...scores);
  return { verdict: top >= AI_AT ? "ai" : top < CLEAR_BELOW ? "clear" : "unsure", score: top };
}

/** Same, for an insert that didn't return its id: finds the new post or reel by its owner and media address. */
export function checkAndSaveAiFor(kind: "post" | "reel", userId: string, mediaUrl: string | null | undefined, files: (File | null | undefined)[]): void {
  if (!mediaUrl || !files.some(Boolean)) return;
  void (async () => {
    try {
      const table = kind === "post" ? "posts" : "reels";
      const col = kind === "post" ? "media_url" : "video_url";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = (await (supabase.from as any)(table).select("id").eq("user_id", userId).eq(col, mediaUrl).order("created_at", { ascending: false }).limit(1)) as { data: { id: string }[] | null };
      checkAndSaveAi(kind, data?.[0]?.id, files);
    } catch { /* no label */ }
  })();
}

/** After a post or reel is created: check its original media and save the result. Never throws. */
export function checkAndSaveAi(kind: "post" | "reel", id: string | null | undefined, files: (File | null | undefined)[]): void {
  if (!id) return;
  const list = files.filter((f): f is File => !!f);
  if (!list.length) return;
  void (async () => {
    try {
      const result = await runVeriPulse(list);
      if (!result) return;
      await (supabase.rpc as unknown as (fn: string, args: Record<string, unknown>) => Promise<unknown>)("set_ai_check", {
        _kind: kind, _id: id, _verdict: result.verdict, _score: result.score,
      });
      window.dispatchEvent(new CustomEvent("prime:ai-checked", { detail: { kind, id, verdict: result.verdict } }));
    } catch { /* no label */ }
  })();
}
