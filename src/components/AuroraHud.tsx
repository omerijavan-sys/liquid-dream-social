import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { canForge, listModules, type SavedModule } from "@/lib/auroraForge";
import { useAuth } from "@/contexts/AuthContext";

const ModuleSandbox = lazy(() => import("@/forge/ModuleSandbox"));

/** Widgets the founder mounted from the Aurora Forge. Hidden for everyone else, and when nothing is mounted. */
const AuroraHud = () => {
  const { user } = useAuth();
  const [mods, setMods] = useState<SavedModule[]>([]);
  const load = useCallback(async () => {
    try { if (!(await canForge())) return setMods([]); setMods((await listModules()).filter((m) => m.mounted)); } catch { setMods([]); }
  }, []);
  useEffect(() => { if (user) void load(); }, [user, load]);
  useEffect(() => { window.addEventListener("aurora:forge-changed", load); return () => window.removeEventListener("aurora:forge-changed", load); }, [load]);
  if (!mods.length) return null;
  return (
    <section className="mx-4 mb-4 space-y-2" aria-label="Aurora HUD">
      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-amber-300/80">Aurora HUD</p>
      {mods.map((m) => (
        <Suspense key={m.rowId + m.version} fallback={null}><ModuleSandbox code={m.code} minHeight={60} maxHeight={360} /></Suspense>
      ))}
    </section>
  );
};
export default AuroraHud;
