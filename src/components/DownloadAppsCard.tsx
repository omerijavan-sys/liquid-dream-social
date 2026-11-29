import { useState } from "react";
import { Capacitor } from "@capacitor/core";
import { Apple, Download, Laptop, Monitor, Smartphone } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

type Os = "android" | "windows" | "mac";
const APPS: { os: Os; name: string; sub: string; file: string; href: string; Icon: typeof Smartphone; tint: string; help: string }[] = [
  { os: "android", name: "Android", sub: "Phones and tablets · .apk", file: "Primegram.apk", href: "/primegram.apk", Icon: Smartphone, tint: "bg-emerald-400/15 text-emerald-200", help: "Open the file when it finishes. If Android asks, allow installs from this browser." },
  { os: "windows", name: "Windows", sub: "PC and laptop · .exe", file: "Primegram-Setup.exe", href: "/Primegram-Setup.exe", Icon: Monitor, tint: "bg-sky-400/15 text-sky-200", help: "If Windows says \"Windows protected your PC\", choose More info, then Run anyway." },
  { os: "mac", name: "Mac", sub: "MacBook and iMac · .dmg", file: "Primegram-mac.dmg", href: "/Primegram-mac.dmg", Icon: Apple, tint: "bg-fuchsia-400/15 text-fuchsia-200", help: "Open the file and drag Primegram into Applications. The first time, right-click it and choose Open." },
];

const detect = (): Os | null => {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  if (/android/i.test(ua)) return "android";
  if (/iphone|ipad|ipod/i.test(ua)) return null;
  if (/windows/i.test(ua)) return "windows";
  if (/macintosh|mac os x/i.test(ua)) return "mac";
  return null;
};

/** Settings: one Download button; tapping it pops up Android, Windows and Mac (hidden inside the Android app). */
const DownloadAppsCard = () => {
  const [open, setOpen] = useState(false);
  if (Capacitor.isNativePlatform()) return null;
  const mine = detect();
  const iphone = typeof navigator !== "undefined" && /iphone|ipad|ipod/i.test(navigator.userAgent);
  const list = [...APPS].sort((a, b) => Number(b.os === mine) - Number(a.os === mine));
  return (
    <>
      <section className="liquid-glass relative z-10 rounded-2xl border border-violet-300/25 p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-400/15"><Laptop className="h-5 w-5 text-violet-200" /></div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-foreground">Get the Primegram app</p>
            <p className="text-[10px] text-muted-foreground">Android, Windows and Mac. Always up to date.</p>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="depth-press inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-violet-500 px-3 py-2 text-[11px] font-semibold text-white hover:bg-violet-400">
            <Download className="h-3.5 w-3.5" /> Download
          </button>
        </div>
      </section>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md border-white/10 bg-[#0d0f1a]/90 text-white backdrop-blur-2xl">
          <DialogHeader>
            <DialogTitle>Download Primegram</DialogTitle>
            <DialogDescription className="text-white/60">Pick your device.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            {list.map(({ os, name, sub, file, href, Icon, tint, help }) => (
              <div key={os} className={`rounded-2xl border p-3 ${os === mine ? "border-violet-300/50 bg-white/[0.07]" : "border-white/10 bg-white/[0.04]"}`}>
                <div className="flex items-center gap-3">
                  <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${tint}`}><Icon className="h-5 w-5" /></div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{name}{os === mine && <span className="ml-2 rounded-full bg-violet-500/30 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-violet-100">Your device</span>}</p>
                    <p className="text-[11px] text-white/60">{sub}</p>
                  </div>
                  <a href={href} download={file} onClick={() => setTimeout(() => setOpen(false), 400)} className="depth-press inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-[11px] font-bold text-black hover:bg-white/90">
                    <Download className="h-3.5 w-3.5" /> Download
                  </a>
                </div>
                <p className="mt-2 text-[10px] leading-relaxed text-white/50">{help}</p>
              </div>
            ))}
          </div>
          {iphone && <p className="text-[11px] text-white/60">On iPhone: open Primegram in Safari, tap Share, then Add to Home Screen.</p>}
        </DialogContent>
      </Dialog>
    </>
  );
};
export default DownloadAppsCard;
