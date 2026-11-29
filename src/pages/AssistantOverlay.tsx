import { lazy, Suspense, useEffect, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { getMusicState } from "@/services/MusicEngine";
import AuroraA11yConsent from "@/components/AuroraA11yConsent";

// start downloading Aurora right away, in parallel with sign-in, instead of after it
const siriImport = import("@/components/SiriAssistant");
const SiriAssistant = lazy(() => siriImport);

/** Tells Android the page is drawn, so its instant native orb hands over to this one. */
const ReadySignal = () => {
  useEffect(() => {
    const t = setTimeout(() => {
      void import("@/services/AuroraDevice").then(({ AuroraDevice, deviceAvailable }) => {
        if (deviceAvailable()) return AuroraDevice.assistantReady?.().catch(() => {});
      }).catch(() => {});
    }, 250); // let the slide-up animation start first
    return () => clearTimeout(t);
  }, []);
  return null;
};

/**
 * The see-through assistant window Android opens from the home screen, lock screen, quick-settings tile, home-screen
 * shortcut or "Hey Aurora": only Aurora's orb and glow, never the whole app.
 */
const AssistantOverlay = () => {
  const { user, loading } = useAuth();
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(0);

  useEffect(() => {
    const st = document.createElement("style");
    st.textContent = "html,body,#root{background:transparent !important;background-image:none !important}";
    document.head.appendChild(st);
    // pick up what was said after "Hey Aurora" so she answers it straight away
    const take = async (fresh: boolean) => {
      try {
        const { AuroraDevice, deviceAvailable } = await import("@/services/AuroraDevice");
        if (deviceAvailable()) {
          const r = await AuroraDevice.consumeAssist();
          if (r.wake !== undefined) (window as unknown as { __auroraWake?: string }).__auroraWake = r.wake;
        }
      } catch { /* not on Android */ }
      if (fresh) setSession((n) => n + 1); // invoked again while open: start a new request
      setReady(true);
    };
    void take(false);
    const again = () => void take(true);
    window.addEventListener("auroraAssist", again);
    return () => { st.remove(); window.removeEventListener("auroraAssist", again); };
  }, []);

  const close = async () => {
    // a song started from here keeps playing: hide the window instead of closing it
    const m = getMusicState();
    const keepAlive = !!m.track && !m.paused;
    try { const { AuroraDevice } = await import("@/services/AuroraDevice"); await AuroraDevice.closeAssistant({ keepAlive }); } catch { window.history.back(); }
  };
  const open = async (path: string) => {
    try { const { AuroraDevice } = await import("@/services/AuroraDevice"); await AuroraDevice.openPrimegram({ path }); } catch { /* ignore */ }
  };
  // Pages can't open inside this small window, so they open in the full app and the overlay closes.
  const nav = (to: string | number) => { if (typeof to === "string") void open(to); };
  if (loading || !ready) return null;
  if (!user) {
    return (
      <div className="fixed inset-0 flex items-end justify-center p-4" onClick={close}>
        <ReadySignal />
        <button onClick={(e) => { e.stopPropagation(); void open("/auth"); }} className="aurora-glass mb-10 rounded-3xl px-5 py-3 text-sm">Sign in to Primegram to use Aurora</button>
      </div>
    );
  }
  return (
    <>
      <div className="fixed inset-0" onClick={close} aria-hidden />
      <AuroraA11yConsent />
      <Suspense fallback={null}>
        <SiriAssistant key={session} open overlay onClose={close} externalNavigate={nav} onOpenTextChat={() => void open("/")} />
        <ReadySignal />
      </Suspense>
    </>
  );
};
export default AssistantOverlay;
