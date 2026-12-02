import { useEffect, useState } from "react";
import { Smartphone, LayoutGrid, Home, Ear } from "lucide-react";
import { toast } from "sonner";
import { AuroraDevice, deviceAvailable } from "@/services/AuroraDevice";

/** Android only: ways to reach Aurora from outside Primegram, like Siri. */
const AssistantSetupCard = () => {
  const [always, setAlways] = useState(false);
  const native = deviceAvailable();
  useEffect(() => { if (native) void AuroraDevice.getAlwaysListen().then((r) => setAlways(r.on)).catch(() => undefined); }, [native]);

  const run = async (f: () => Promise<{ ok?: boolean; message?: string }>, okMsg: string) => {
    if (!native) { toast("This works in the Primegram Android app."); return; }
    try { const r = await f(); if (r.ok) toast(okMsg); else toast(r.message ?? "That didn't work on this phone."); }
    catch { toast.error("That didn't work on this phone."); }
  };
  const flipAlways = async () => {
    if (!native) { toast("This works in the Primegram Android app."); return; }
    const on = !always;
    if (on) {
      try {
        const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
        await SpeechRecognition.requestPermissions(); // only asks; the service itself checks the real microphone permission
      } catch { /* plugin missing: let Android decide */ }
    }
    const r = await AuroraDevice.setAlwaysListen({ on }).catch(() => ({ ok: false, message: "Couldn't change it." }));
    if (!r.ok) { toast.error(r.message ?? "Couldn't change it."); return; }
    setAlways(on);
    toast(on ? "Say \"Hey Aurora\" any time, even with the screen off. For this to open her from other apps, allow \"Display over other apps\" and set Aurora as your assistant too." : "Always listening is off.");
    if (on) {
      try { const o = await AuroraDevice.overlayStatus(); if (!o.granted) await AuroraDevice.overlaySettings(); } catch { /* older app */ }
      void import("@/lib/bargeIn").then((m) => m.askBatteryOnce());
    }
  };

  const row = "aurora-glass flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm";
  return (
    <div className="space-y-2">
      <button onClick={() => run(() => AuroraDevice.openAssistantSettings(), "Choose Aurora under Default digital assistant app.")} className={row}>
        <span className="flex items-center gap-2"><Smartphone className="h-4 w-4" />Make Aurora my phone's assistant</span>
        <span className="text-xs text-white/70">Set up</span>
      </button>
      <button onClick={() => run(() => AuroraDevice.pinShortcut(), "Confirm to add Aurora to your home screen.")} className={row}>
        <span className="flex items-center gap-2"><Home className="h-4 w-4" />Add Aurora to my home screen</span>
        <span className="text-xs text-white/70">Add</span>
      </button>
      <button onClick={() => run(() => AuroraDevice.addTile(), "Confirm to add the Aurora tile.")} className={row}>
        <span className="flex items-center gap-2"><LayoutGrid className="h-4 w-4" />Add Aurora to quick settings</span>
        <span className="text-xs text-white/70">Add</span>
      </button>
      <button onClick={flipAlways} className={row}>
        <span className="flex flex-col">
          <span className="flex items-center gap-2"><Ear className="h-4 w-4" />Always listen for "Hey Aurora"</span>
          <span className="mt-0.5 text-[11px] text-white/60">Works with Primegram closed, while the phone is unlocked. Uses more battery.</span>
        </span>
        <span className={`rounded-full px-2 py-0.5 text-xs ${always ? "bg-violet-400/30" : "bg-white/10 text-white/60"}`}>{always ? "On" : "Off"}</span>
      </button>
    </div>
  );
};
export default AssistantSetupCard;
