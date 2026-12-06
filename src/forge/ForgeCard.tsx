import { lazy, Suspense, useState } from "react";
import { Check, Code2, Eye, EyeOff, LayoutDashboard, Loader2, Save, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { lintModule, saveModule, setMounted, type ForgeModule } from "@/lib/auroraForge";

const ModuleSandbox = lazy(() => import("./ModuleSandbox"));

/** A module Aurora just wrote: preview it in the sandbox, save it to the Forge, or mount it on the HUD. */
const ForgeCard = ({ module: m }: { module: ForgeModule }) => {
  const [preview, setPreview] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState<"" | "save" | "mount">("");
  const [saved, setSaved] = useState<{ rowId: string; mounted: boolean; version: number } | null>(null);
  const warnings = lintModule(m.code);

  const save = async (mount: boolean) => {
    setBusy(mount ? "mount" : "save");
    try {
      const s = await saveModule(m);
      if (mount) await setMounted(s.rowId, true);
      setSaved({ rowId: s.rowId, mounted: mount || s.mounted, version: s.version });
      toast.success(mount ? "Mounted on your HUD" : `Saved to the Forge (v${s.version})`);
      if (mount) window.dispatchEvent(new Event("aurora:forge-changed"));
    } catch (e) { toast.error((e as Error).message); }
    setBusy("");
  };

  return (
    <div className="mt-2 space-y-2 rounded-2xl border border-amber-400/25 bg-gradient-to-br from-amber-400/10 to-rose-500/10 p-3">
      <div className="flex items-start gap-2">
        <Code2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{m.name}</p>
          <p className="text-[11px] text-white/60">{m.description}</p>
        </div>
        <span className="shrink-0 rounded-full border border-white/15 px-2 py-0.5 text-[10px] uppercase tracking-wide text-white/70">{m.category}</span>
      </div>
      {warnings.length > 0 && (
        <p className="flex items-start gap-1 text-[11px] text-amber-200"><TriangleAlert className="mt-0.5 h-3 w-3 shrink-0" />{warnings.join(" ")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <button onClick={() => setPreview((v) => !v)} className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium active:scale-95">{preview ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}{preview ? "Hide preview" : "Preview"}</button>
        <button disabled={!!busy} onClick={() => save(false)} className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5 text-xs font-medium active:scale-95 disabled:opacity-50">{busy === "save" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : saved ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Save className="h-3.5 w-3.5" />}{saved ? `Saved v${saved.version}` : "Save"}</button>
        <button disabled={!!busy || saved?.mounted} onClick={() => save(true)} className="inline-flex items-center gap-1 rounded-xl border border-amber-300/40 bg-amber-300/15 px-2.5 py-1.5 text-xs font-semibold text-amber-100 active:scale-95 disabled:opacity-50">{busy === "mount" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LayoutDashboard className="h-3.5 w-3.5" />}{saved?.mounted ? "On your HUD" : "Mount on HUD"}</button>
        <button onClick={() => setShowCode((v) => !v)} className="rounded-xl px-2 py-1.5 text-xs text-white/60 underline-offset-2 hover:underline">{showCode ? "Hide code" : "View code"}</button>
      </div>
      {preview && <Suspense fallback={<div className="grid h-20 place-items-center"><Loader2 className="h-4 w-4 animate-spin" /></div>}><ModuleSandbox code={m.code} /></Suspense>}
      {showCode && <pre className="max-h-64 overflow-auto rounded-xl bg-black/50 p-3 text-[11px] leading-snug text-white/80">{m.code}</pre>}
    </div>
  );
};
export default ForgeCard;
