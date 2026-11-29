import { Capacitor } from "@capacitor/core";
import { Download, Monitor } from "lucide-react";

export const WINDOWS_EXE_URL = "/Primegram-Setup.exe";

/** Settings: download the Windows app (hidden inside the Android app, where it's no use). */
const WindowsDownloadCard = () => {
  if (Capacitor.isNativePlatform()) return null;
  const onWindows = typeof navigator !== "undefined" && /windows/i.test(navigator.userAgent);
  return (
    <section className={`liquid-glass relative z-10 rounded-2xl border p-4 ${onWindows ? "border-sky-300/40" : "border-sky-300/20"}`}>
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-400/15"><Monitor className="h-5 w-5 text-sky-200" /></div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-foreground">Primegram for Windows</p>
          <p className="text-[10px] text-muted-foreground">Install the desktop app on your PC or laptop. Always up to date.</p>
        </div>
        <a href={WINDOWS_EXE_URL} download="Primegram-Setup.exe" className="depth-press inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-sky-500 px-3 py-2 text-[11px] font-semibold text-black hover:bg-sky-400">
          <Download className="h-3.5 w-3.5" /> Download .exe
        </a>
      </div>
      <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground">
        If Windows says "Windows protected your PC", choose <b>More info</b>, then <b>Run anyway</b>. This appears for new apps and goes away as more people install it.
      </p>
    </section>
  );
};
export default WindowsDownloadCard;
