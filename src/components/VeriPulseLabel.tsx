import { useEffect, useState } from "react";
import { BadgeCheck, Sparkles } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { AiVerdict } from "@/lib/veripulse/check";

// The VeriPulse result for each post or reel, looked up in small batches so a feed of 20 posts makes one query.
type Kind = "post" | "reel";
const cache = new Map<string, AiVerdict | null>();
const subs = new Map<string, Set<(v: AiVerdict | null) => void>>();
const queued: Record<Kind, Set<string>> = { post: new Set(), reel: new Set() };
let timer: ReturnType<typeof setTimeout> | null = null;

const key = (kind: Kind, id: string) => `${kind}:${id}`;
const publish = (k: string, v: AiVerdict | null) => { cache.set(k, v); subs.get(k)?.forEach((f) => f(v)); };

async function flush() {
  timer = null;
  for (const kind of ["post", "reel"] as Kind[]) {
    const ids = [...queued[kind]];
    queued[kind].clear();
    for (let i = 0; i < ids.length; i += 100) {
      const chunk = ids.slice(i, i + 100);
      const table = kind === "post" ? "posts" : "reels";
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = (await (supabase.from as any)(table).select("id, ai_verdict").in("id", chunk)) as { data: { id: string; ai_verdict: AiVerdict | null }[] | null; error: unknown };
      if (error) { chunk.forEach((id) => cache.delete(key(kind, id))); continue; } // e.g. before the database change: try again later
      const found = new Map((data ?? []).map((r) => [r.id, r.ai_verdict]));
      chunk.forEach((id) => publish(key(kind, id), found.get(id) ?? null));
    }
  }
}

function want(kind: Kind, id: string) {
  const k = key(kind, id);
  if (cache.has(k)) return;
  cache.set(k, null);
  queued[kind].add(id);
  timer ??= setTimeout(() => void flush(), 60);
}

// A post just checked on this phone shows its label without a reload.
if (typeof window !== "undefined") {
  window.addEventListener("prime:ai-checked", (e) => {
    const d = (e as CustomEvent<{ kind: Kind; id: string; verdict: AiVerdict }>).detail;
    if (d?.id) publish(key(d.kind, d.id), d.verdict);
  });
}

export function useAiVerdict(kind: Kind, id: string | null | undefined): AiVerdict | null {
  const [v, setV] = useState<AiVerdict | null>(() => (id ? cache.get(key(kind, id)) ?? null : null));
  useEffect(() => {
    if (!id) { setV(null); return; }
    const k = key(kind, id);
    let set = subs.get(k);
    if (!set) { set = new Set(); subs.set(k, set); }
    set.add(setV);
    setV(cache.get(k) ?? null);
    want(kind, id);
    return () => { set!.delete(setV); };
  }, [kind, id]);
  return v;
}

/** "AI content" or "Verified by VeriPulse" at the top of a post. Nothing while unchecked, unsure or on error. */
const VeriPulseLabel = ({ kind = "post", id, onDark = false }: { kind?: Kind; id?: string | null; onDark?: boolean }) => {
  const verdict = useAiVerdict(kind, id);
  if (verdict === "ai") {
    return (
      <span title="VeriPulse found signs this was made with AI" className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${onDark ? "bg-black/45 text-amber-300 backdrop-blur" : "bg-amber-500/15 text-amber-500"}`}>
        <Sparkles className="h-3 w-3" aria-hidden />AI content
      </span>
    );
  }
  if (verdict === "clear") {
    return (
      <span title="VeriPulse found no signs of AI" className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${onDark ? "bg-black/45 text-emerald-300 backdrop-blur" : "bg-emerald-500/15 text-emerald-500"}`}>
        <BadgeCheck className="h-3 w-3" aria-hidden />Verified by VeriPulse
      </span>
    );
  }
  return null;
};

export default VeriPulseLabel;
