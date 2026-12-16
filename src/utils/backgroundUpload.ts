import { toast } from "sonner";
import { useSyncExternalStore } from "react";

export type UploadJob = { id: number; label: string; message: string; pct: number; status: "running" | "done" | "error" };

let jobs: UploadJob[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => { jobs = [...jobs]; listeners.forEach((l) => l()); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function useUploadJobs() {
  return useSyncExternalStore(subscribe, () => jobs);
}

/**
 * Runs an upload/publish job without blocking the screen. The person taps once, lands back on the feed
 * and a progress bar below the stories on the home feed tracks the job until it finishes.
 */
export function runInBackground<T>(label: string, job: (setProgress: (msg: string) => void) => Promise<T>, onDone?: (r: T) => void, onError?: (error: unknown) => void) {
  const entry: UploadJob = { id: nextId++, label, message: `${label}…`, pct: 4, status: "running" };
  jobs.push(entry); emit();
  // Storage uploads don't report bytes, so ease towards 92% while the job runs and snap to 100% when it lands.
  // Steps that report a real percentage ("Optimizing video… 45%", "Uploading video… 30%") drive the bar exactly.
  let exact = false;
  const tick = window.setInterval(() => {
    if (exact) return;
    entry.pct = Math.min(92, entry.pct + (92 - entry.pct) * 0.06 + 0.3);
    emit();
  }, 400);
  const remove = (ms: number) => window.setTimeout(() => { jobs = jobs.filter((j) => j.id !== entry.id); emit(); }, ms);
  const setProgress = (msg: string) => {
    const m = /(\d{1,3})\s*%\s*$/.exec(msg);
    entry.message = m ? msg.slice(0, m.index).trim() : msg;
    exact = !!m;
    if (m) entry.pct = Math.max(2, Math.min(99, Number(m[1])));
    else if (entry.pct > 92) entry.pct = 8; // a new step without a percentage starts a fresh bar
    emit();
  };
  job(setProgress)
    .then((r) => { window.clearInterval(tick); entry.pct = 100; entry.status = "done"; entry.message = `${label} — done`; emit(); remove(1600); onDone?.(r); })
    .catch((e) => {
      window.clearInterval(tick); entry.status = "error"; emit(); remove(300);
      toast.error(e instanceof Error ? e.message : `${label} failed`);
      onError?.(e);
    });
}
