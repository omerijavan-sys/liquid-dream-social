import { Gauge } from "lucide-react";
import { setDataSaver, useDataSaver } from "@/lib/dataSaver";

const DataSaverToggle = () => {
  const on = useDataSaver();
  return (
    <button onClick={() => setDataSaver(!on)} className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left text-sm">
      <span className="flex flex-col">
        <span className="flex items-center gap-2"><Gauge className="h-4 w-4" />Data saver</span>
        <span className="mt-0.5 text-[11px] text-white/60">Videos in your feed wait for a tap instead of playing on their own. Uses much less bundles.</span>
      </span>
      <span className={`rounded-full px-2 py-0.5 text-xs ${on ? "bg-emerald-400/25 text-emerald-100" : "bg-white/10 text-white/60"}`}>{on ? "On" : "Off"}</span>
    </button>
  );
};
export default DataSaverToggle;
