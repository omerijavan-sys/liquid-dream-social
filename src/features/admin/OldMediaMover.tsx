import { useEffect, useRef, useState } from "react";
import { HardDriveDownload, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";

const rpc = supabase.rpc.bind(supabase) as unknown as (f: string, a?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;

/**
 * Admin › Overview: photos and videos still on the old, locked storage load slowly or stall (older reels and posts).
 * This copies each file to the current storage (Cloudflare R2) and repoints every post, reel, avatar and message using it.
 * Safe to stop and run again: finished files are no longer listed.
 */
const OldMediaMover = ({ className = "" }: { className?: string }) => {
  const [left, setLeft] = useState<string[] | null>(null);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [failed, setFailed] = useState<{ url: string; why: string }[]>([]);
  const stop = useRef(false);

  const load = async () => {
    const { data, error } = await rpc("admin_old_media");
    if (error) { setLeft([]); return; }
    setLeft([...new Set(((data ?? []) as { url: string }[]).map((r) => r.url).filter(Boolean))]);
  };
  useEffect(() => { void load(); }, []);

  const run = async () => {
    if (!left?.length) return;
    stop.current = false; setRunning(true); setDone(0); setFailed([]);
    const { data: { session } } = await supabase.auth.getSession();
    const bad: { url: string; why: string }[] = [];
    let n = 0;
    for (const url of left) {
      if (stop.current) break;
      try {
        const r = await fetch("/api/migrate-media", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token ?? ""}` }, body: JSON.stringify({ url }) });
        const j = (await r.json().catch(() => ({}))) as { url?: string; error?: string };
        if (!r.ok || !j.url) throw new Error(j.error || `HTTP ${r.status}`);
        const { error } = await rpc("admin_move_media", { _old: url, _new: j.url });
        if (error) throw new Error(error.message);
      } catch (e) { bad.push({ url, why: e instanceof Error ? e.message : String(e) }); setFailed([...bad]); }
      n++; setDone(n);
    }
    setRunning(false);
    await load();
  };

  if (left === null) return null;
  return (
    <div className={`rounded-2xl border border-white/10 p-4 ${className}`}>
      <p className="flex items-center gap-2 text-sm font-semibold"><HardDriveDownload className="h-4 w-4 text-primary" />Old storage</p>
      {left.length === 0 ? (
        <p className="mt-1 text-sm text-muted-foreground">Every photo and video is on the new storage.</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-muted-foreground">{left.length} files (older posts, reels, pictures) are still on the old storage, so they load slowly or stall. Move them to the new storage; you can stop and continue later.</p>
          {running && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={done} aria-valuemax={left.length} aria-label="Moving files">
              <div className="h-full bg-primary transition-all" style={{ width: `${(done / left.length) * 100}%` }} />
            </div>
          )}
          <div className="mt-3 flex items-center gap-2">
            {running
              ? <Button size="sm" variant="secondary" onClick={() => { stop.current = true; }}><Loader2 className="mr-1 h-4 w-4 animate-spin" />Moving {done}/{left.length} · Stop</Button>
              : <Button size="sm" onClick={() => void run()}>Move {left.length} files</Button>}
          </div>
        </>
      )}
      {failed.length > 0 && !running && (
        <details className="mt-2 text-xs text-muted-foreground">
          <summary>{failed.length} couldn't be moved (the old storage may be refusing them). Try again later.</summary>
          <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto">{failed.slice(0, 50).map((f) => <li key={f.url} className="truncate">{f.why} · {f.url.split("/").pop()}</li>)}</ul>
        </details>
      )}
    </div>
  );
};

export default OldMediaMover;
