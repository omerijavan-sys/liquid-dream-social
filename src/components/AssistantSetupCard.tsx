import { Smartphone } from "lucide-react";
import { toast } from "sonner";

/** Android only: shortcut to the "Default digital assistant app" setting so Aurora answers a home-button long press. */
const AssistantSetupCard = () => {
  const open = async () => {
    try {
      const { AuroraDevice, deviceAvailable } = await import("@/services/AuroraDevice");
      if (!deviceAvailable()) { toast("This works in the Primegram Android app."); return; }
      await AuroraDevice.openAssistantSettings();
      toast("Choose Aurora under Default digital assistant app.");
    } catch { toast.error("Couldn't open the settings. Look for Default apps > Digital assistant app."); }
  };
  return (
    <button onClick={open} className="aurora-glass flex w-full items-center justify-between rounded-2xl px-4 py-3 text-left text-sm">
      <span className="flex items-center gap-2"><Smartphone className="h-4 w-4" />Make Aurora my phone's assistant</span>
      <span className="text-xs text-white/70">Set up</span>
    </button>
  );
};
export default AssistantSetupCard;
