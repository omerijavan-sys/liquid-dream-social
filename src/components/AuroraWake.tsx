import { useEffect, useRef } from "react";
import { chime } from "@/lib/auroraSpeech";

export const WAKE_KEY = "aurora_wake";
export const wakeEnabled = () => { try { return localStorage.getItem(WAKE_KEY) === "1"; } catch { return false; } };
export const setWakeEnabled = (v: boolean) => { try { localStorage.setItem(WAKE_KEY, v ? "1" : "0"); } catch { /* ignore */ } window.dispatchEvent(new Event("aurora:wake-toggle")); };

/**
 * "Hey Aurora": while switched on and the app is on screen, listens for the wake phrase and opens Aurora.
 * It runs on Aurora's own offline keyword spotter in the Android app (no Google speech service, nothing uploaded).
 * Browsers only offer Google's recogniser, so the wake word is app-only; on the web, tap the mic instead.
 */
const AuroraWake = () => {
  const overlay = useRef(false);

  useEffect(() => {
    let alive = true, poll = 0;
    let dev: typeof import("@/services/AuroraDevice") | null = null;
    const handles: Array<{ remove: () => Promise<void> }> = [];
    const wanted = () => alive && wakeEnabled() && !overlay.current && document.visibilityState === "visible";
    const stop = () => { window.clearInterval(poll); poll = 0; void dev?.AuroraDevice.wakeStop().catch(() => undefined); };
    // the spotter stops itself after hearing the phrase and needs its model once: keep nudging it while wanted
    const nudge = () => { if (wanted()) void dev?.AuroraDevice.wakeStart().catch(() => { window.clearInterval(poll); poll = 0; }); };
    const refresh = () => {
      if (!dev || !wanted()) { stop(); return; }
      nudge();
      if (!poll) poll = window.setInterval(nudge, 3000);
    };
    const onOverlay = (e: Event) => { overlay.current = !!(e as CustomEvent).detail; if (overlay.current) stop(); else setTimeout(refresh, 800); };

    void (async () => {
      const m = await import("@/services/AuroraDevice");
      if (!alive || !m.deviceAvailable()) return;
      dev = m;
      handles.push(await m.AuroraDevice.addListener("auroraWake", () => {
        if (!wanted()) return;
        stop(); chime();
        overlay.current = true;
        (window as unknown as { __auroraWake?: string }).__auroraWake = ""; // woken by voice: Aurora listens for the command next
        window.dispatchEvent(new Event("aurora:voice"));
      }));
      refresh();
    })();

    window.addEventListener("aurora:wake-toggle", refresh);
    window.addEventListener("aurora:overlay", onOverlay);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false; stop();
      handles.forEach((h) => void h.remove());
      window.removeEventListener("aurora:wake-toggle", refresh);
      window.removeEventListener("aurora:overlay", onOverlay);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return null;
};
export default AuroraWake;
