import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Code2, LayoutDashboard, Loader2, Play, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { canForge, deleteModule, listModules, lintModule, setMounted, type SavedModule } from "@/lib/auroraForge";

const ModuleSandbox = lazy(() => import("@/forge/ModuleSandbox"));

/** The Laboratory: every module Aurora has built for the founder. Run, mount on the HUD, read the code, or delete. */
const ForgePage = () => {
  const navigate = useNavigate();
  const [ok, setOk] = useState<boolean | null>(null);
  const [mods, setMods] = useState<SavedModule[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    const allowed = await canForge(); setOk(allowed);
    if (allowed) { try { setMods(await listModules()); } catch (e) { toast.error((e as Error).message); } }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const toggle = async (m: SavedModule) => {
    try { await setMounted(m.rowId, !m.mounted); setMods((p) => p.map((x) => x.rowId === m.rowId ? { ...x, mounted: !m.mounted } : x)); window.dispatchEvent(new Event("aurora:forge-changed")); }
    catch (e) { toast.error((e as Error).message); }
  };
  const remove = async (m: SavedModule) => {
    if (!window.confirm(`Delete “${m.name}”?`)) return;
    try { await deleteModule(m.rowId); setMods((p) => p.filter((x) => x.rowId !== m.rowId)); window.dispatchEvent(new Event("aurora:forge-changed")); }
    catch (e) { toast.error((e as Error).message); }
  };

  return (
    <div className="min-h-screen bg-[#050508] px-4 pb-16 pt-4 text-white">
      <button onClick={() => navigate(-1)} className="mb-3 inline-flex items-center gap-1 text-sm text-white/70"><ArrowLeft className="h-4 w-4" />Back</button>
      <h1 className="text-xl font-semibold">Aurora Forge</h1>
      <p className="mb-4 text-sm text-white/60">The Laboratory. Ask Aurora in chat to build a tool, then preview it, save it and mount it on your HUD. Modules run in an isolated sandbox with no network access.</p>
      {ok === null && <Loader2 className="h-5 w-5 animate-spin text-white/50" />}
      {ok === false && <p className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">The Forge is restricted to the founder account.</p>}
      {ok && mods.length === 0 && <p className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/70">Nothing forged yet. Try: “Aurora, build me a tip calculator widget.”</p>}
      <div className="space-y-3">
        {mods.map((m) => (
          <div key={m.rowId} className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3 backdrop-blur-xl">
            <div className="flex items-start gap-2">
              <Code2 className="mt-0.5 h-4 w-4 text-amber-300" />
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold">{m.name} <span className="text-[10px] font-normal text-white/50">v{m.version}</span></p><p className="text-[11px] text-white/60">{m.description}</p></div>
              <span className="rounded-full border border-white/15 px-2 py-0.5 text-[10px] uppercase text-white/70">{m.category}</span>
            </div>
            {lintModule(m.code).length > 0 && <p className="text-[11px] text-amber-200">{lintModule(m.code).join(" ")}</p>}
            <div className="flex flex-wrap gap-2 text-xs">
              <button onClick={() => setOpen(open === m.rowId ? null : m.rowId)} className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 px-2.5 py-1.5"><Play className="h-3.5 w-3.5" />{open === m.rowId ? "Close" : "Run"}</button>
              <button onClick={() => toggle(m)} className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 ${m.mounted ? "border-amber-300/50 bg-amber-300/20 text-amber-100" : "border-white/15 bg-white/10"}`}><LayoutDashboard className="h-3.5 w-3.5" />{m.mounted ? "On HUD" : "Mount on HUD"}</button>
              <button onClick={() => setCode(code === m.rowId ? null : m.rowId)} className="px-2 py-1.5 text-white/60 hover:underline">{code === m.rowId ? "Hide code" : "Code"}</button>
              <button onClick={() => remove(m)} className="ml-auto inline-flex items-center gap-1 px-2 py-1.5 text-rose-300"><Trash2 className="h-3.5 w-3.5" />Delete</button>
            </div>
            {open === m.rowId && <Suspense fallback={null}><ModuleSandbox code={m.code} minHeight={120} maxHeight={640} /></Suspense>}
            {code === m.rowId && <pre className="max-h-72 overflow-auto rounded-xl bg-black/50 p-3 text-[11px] leading-snug text-white/80">{m.code}</pre>}
          </div>
        ))}
      </div>
    </div>
  );
};
export default ForgePage;
