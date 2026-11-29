import { lazy, Suspense, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import AuroraWake from "./AuroraWake";
import AuroraA11yConsent from "./AuroraA11yConsent";
import { warmSpeech } from "@/lib/auroraSpeech";

const loadSiri = () => import("./SiriAssistant");
const SiriAssistant = lazy(loadSiri);

/** App-wide home of Aurora's hands-free voice mode: opens from the chat's Voice mode button or the "Hey Aurora" wake phrase. */
const AuroraVoiceHost = () => {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const on = () => { setLoaded(true); setOpen(true); };
    window.addEventListener("aurora:voice", on);
    // Android launched us as the default digital assistant (home long-press, power button, corner swipe): open voice mode.
    const check = async () => {
      try {
        const { AuroraDevice, deviceAvailable } = await import("@/services/AuroraDevice");
        if (!deviceAvailable()) return;
        const r = await AuroraDevice.consumeAssist();
        if (r.path) navigate(r.path);
        else if (r.pending) on();
      } catch { /* not on Android */ }
    };
    void check();
    // preload voice mode while the app is idle, so tapping Voice mode or "Hey Aurora" opens instantly
    const idle = (window as unknown as { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    const pre = () => { void loadSiri(); warmSpeech(); };
    if (idle) idle(pre); else setTimeout(pre, 3000);
    window.addEventListener("auroraAssist", check);
    return () => { window.removeEventListener("aurora:voice", on); window.removeEventListener("auroraAssist", check); };
  }, [navigate]);
  return (
    <>
      <AuroraWake />
      <AuroraA11yConsent />
      {loaded && (
        <Suspense fallback={null}>
          <SiriAssistant open={open} onClose={() => setOpen(false)} onOpenTextChat={() => window.dispatchEvent(new Event("prime:openOrb"))} />
        </Suspense>
      )}
    </>
  );
};
export default AuroraVoiceHost;
