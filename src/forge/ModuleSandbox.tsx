import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * Runs Aurora-written code in an isolated iframe: no cookies, storage, Primegram data or network
 * (sandbox="allow-scripts" gives it an empty origin, and its own CSP blocks every outgoing request).
 * Only the founder's own saved modules are ever run here.
 */
const doc = (origin: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${origin} 'unsafe-eval' 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri 'none'">
<style>html,body{margin:0;background:transparent;color:#fff;font-family:system-ui,-apple-system,sans-serif}*{box-sizing:border-box}</style>
<script src="${origin}/forge/tailwind.js"></script></head><body><div id="root"></div><script src="${origin}/forge/runtime.js"></script></body></html>`;

interface Props { code: string; minHeight?: number; maxHeight?: number; className?: string; onError?: (m: string) => void }

const ModuleSandbox = ({ code, minHeight = 80, maxHeight = 520, className = "", onError }: Props) => {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(minHeight);
  const [status, setStatus] = useState<"loading" | "ok" | "error">("loading");
  const [error, setError] = useState("");
  const srcDoc = useMemo(() => doc(window.location.origin), []);
  const latest = useRef(code);
  latest.current = code;

  useEffect(() => {
    const send = () => ref.current?.contentWindow?.postMessage({ type: "run", code: latest.current }, "*");
    const onMsg = (e: MessageEvent) => {
      if (e.source !== ref.current?.contentWindow || !e.data?.aurora) return;
      const d = e.data;
      if (d.type === "ready") send();
      else if (d.type === "ran") { setStatus("ok"); setError(""); }
      else if (d.type === "height" && typeof d.h === "number") setHeight(Math.min(maxHeight, Math.max(minHeight, d.h)));
      else if (d.type === "error") { setStatus("error"); setError(String(d.message).slice(0, 300)); onError?.(String(d.message)); }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [maxHeight, minHeight, onError]);

  // Re-run when the code changes (the runtime is already loaded by then).
  useEffect(() => { setStatus("loading"); ref.current?.contentWindow?.postMessage({ type: "run", code }, "*"); }, [code]);

  return (
    <div className={`relative overflow-hidden rounded-2xl border border-white/10 bg-[#050508] ${className}`}>
      <iframe ref={ref} title="Aurora module" sandbox="allow-scripts" srcDoc={srcDoc} style={{ width: "100%", height, border: 0, display: "block", colorScheme: "dark" }} />
      {status === "loading" && <div className="pointer-events-none absolute inset-0 grid place-items-center"><Loader2 className="h-4 w-4 animate-spin text-white/50" /></div>}
      {status === "error" && <p className="border-t border-white/10 px-3 py-2 text-xs text-rose-300">{error}</p>}
    </div>
  );
};
export default ModuleSandbox;
