import { lazy, Suspense, useEffect, useState } from "react";
import AuroraWake from "./AuroraWake";

const SiriAssistant = lazy(() => import("./SiriAssistant"));

/** App-wide home of Aurora's hands-free voice mode: opens from the chat's Voice mode button or the "Hey Aurora" wake phrase. */
const AuroraVoiceHost = () => {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const on = () => { setLoaded(true); setOpen(true); };
    window.addEventListener("aurora:voice", on);
    // Android launched us as the default digital assistant (home long-press, power button, corner swipe): open voice mode.
    const check = async () => {
      try {
        const { AuroraDevice, deviceAvailable } = await import("@/services/AuroraDevice");
        if (deviceAvailable() && (await AuroraDevice.consumeAssist()).pending) on();
      } catch { /* not on Android */ }
    };
    void check();
    window.addEventListener("auroraAssist", check);
    return () => { window.removeEventListener("aurora:voice", on); window.removeEventListener("auroraAssist", check); };
  }, []);
  return (
    <>
      <AuroraWake />
      {loaded && (
        <Suspense fallback={null}>
          <SiriAssistant open={open} onClose={() => setOpen(false)} onOpenTextChat={() => window.dispatchEvent(new Event("prime:openOrb"))} />
        </Suspense>
      )}
    </>
  );
};
export default AuroraVoiceHost;
