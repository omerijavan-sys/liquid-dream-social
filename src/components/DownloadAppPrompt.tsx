import { useEffect, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Download, X } from "lucide-react";

const APK = "/primegram.apk";
const SHOW_MS = 2000; // stays on screen for 2 seconds, then slides away
let shownThisLoad = false; // once per page load, not on every route change

/** Website only: every time someone opens Primegram in a browser, invite them to get the Android app. */
const DownloadAppPrompt = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (shownThisLoad || Capacitor.isNativePlatform()) return;
    if (window.location.pathname === "/connect") return; // never over the Allow button of another app's sign-in
    const ua = navigator.userAgent;
    if (/iPhone|iPad|iPod/i.test(ua)) return; // the Android app can't be installed on iPhones
    if (window.matchMedia?.("(display-mode: standalone)").matches) return; // already installed as an app
    let hide: ReturnType<typeof setTimeout> | undefined;
    const t = setTimeout(() => { shownThisLoad = true; setOpen(true); hide = setTimeout(() => setOpen(false), SHOW_MS); }, 800);
    return () => { clearTimeout(t); clearTimeout(hide); };
  }, []);
  if (!open) return null;
  return (
    <div role="dialog" aria-label="Download the Primegram app" className="fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[90] mx-auto flex max-w-md items-center gap-3 overflow-hidden rounded-2xl border border-white/30 bg-black p-3.5 text-white shadow-2xl animate-in slide-in-from-bottom-4">
      <img src="/favicon.png" alt="" className="h-12 w-12 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="text-base font-bold leading-tight text-white">Download the app</p>
        <p className="text-sm font-medium leading-snug text-white">For a better experience</p>
      </div>
      <a href={APK} download="primegram.apk" onClick={() => setOpen(false)} className="flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-400 px-4 py-2.5 text-sm font-bold text-black"><Download className="h-3.5 w-3.5" />Download</a>
      <button onClick={() => setOpen(false)} aria-label="Dismiss" className="shrink-0 p-1 text-white"><X className="h-5 w-5" /></button>
      <span aria-hidden className="absolute inset-x-0 bottom-0 h-1 origin-left bg-emerald-400" style={{ animation: `dl-shrink ${SHOW_MS}ms linear forwards` }} />
      <style>{`@keyframes dl-shrink { from { transform: scaleX(1) } to { transform: scaleX(0) } }`}</style>
    </div>
  );
};
export default DownloadAppPrompt;
