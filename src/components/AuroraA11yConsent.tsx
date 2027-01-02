import { isPlayBuild } from "@/utils/playStore";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

/**
 * Google Play requires a clear in-app explanation, with an explicit "Allow", before an app asks for the Accessibility
 * permission. Shown when a command needs it (tap, type, scroll in other apps).
 */
const AuroraA11yConsent = () => {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const on = () => setOpen(true);
    window.addEventListener("aurora:a11y-consent", on);
    return () => window.removeEventListener("aurora:a11y-consent", on);
  }, []);
  if (!open || isPlayBuild()) return null;
  const allow = async () => {
    setOpen(false);
    try { localStorage.setItem("aurora_a11y_consent", new Date().toISOString()); } catch { /* ignore */ }
    const { AuroraDevice } = await import("@/services/AuroraDevice");
    await AuroraDevice.openA11ySettings().catch(() => undefined);
  };
  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-end justify-center lg-scrim p-4 backdrop-blur-sm sm:items-center">
      <div className="aurora-glass w-full max-w-md space-y-3 rounded-3xl p-5 text-white">
        <p className="text-lg font-bold">Let Aurora use other apps for you?</p>
        <p className="text-sm text-white/80">To tap, type and scroll in other apps when you ask her to, Aurora needs Android's <b>Accessibility</b> permission.</p>
        <ul className="list-disc space-y-1 pl-5 text-xs text-white/75">
          <li>Aurora reads what's on screen only while carrying out a command you gave, to find the button or box you named.</li>
          <li>Screen text is used on your phone only. It is never saved, uploaded or shared, and password fields are never read.</li>
          <li>She acts only on your spoken or typed requests, and won't tap anything that pays, deletes or signs out.</li>
          <li>You can switch it off any time in Settings › Accessibility › Aurora.</li>
        </ul>
        <div className="flex gap-2 pt-1">
          <button onClick={() => setOpen(false)} className="flex-1 rounded-2xl bg-white/10 py-3 text-sm font-semibold">Not now</button>
          <button onClick={() => void allow()} className="flex-1 rounded-2xl bg-gradient-to-r from-violet-500 to-fuchsia-500 py-3 text-sm font-bold">Allow</button>
        </div>
      </div>
    </div>,
    document.body,
  );
};
export default AuroraA11yConsent;
