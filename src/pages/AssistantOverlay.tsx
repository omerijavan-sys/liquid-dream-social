import { lazy, Suspense, useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";

const SiriAssistant = lazy(() => import("@/components/SiriAssistant"));

/** The see-through assistant window Android opens from the home screen: only Aurora's orb and glow, never the whole app. */
const AssistantOverlay = () => {
  const { user, loading } = useAuth();
  useEffect(() => {
    const st = document.createElement("style");
    st.textContent = "html,body,#root{background:transparent !important;background-image:none !important}";
    document.head.appendChild(st);
    return () => st.remove();
  }, []);
  const close = async () => {
    try { const { AuroraDevice } = await import("@/services/AuroraDevice"); await AuroraDevice.closeAssistant(); } catch { window.history.back(); }
  };
  const open = async (path: string) => {
    try { const { AuroraDevice } = await import("@/services/AuroraDevice"); await AuroraDevice.openPrimegram({ path }); } catch { /* ignore */ }
  };
  // Pages can't open inside this small window, so they open in the full app and the overlay closes.
  const nav = (to: string | number) => { if (typeof to === "string") void open(to); };
  if (loading) return null;
  if (!user) {
    return (
      <div className="fixed inset-0 flex items-end justify-center p-4" onClick={close}>
        <button onClick={(e) => { e.stopPropagation(); void open("/auth"); }} className="aurora-glass mb-10 rounded-3xl px-5 py-3 text-sm">Sign in to Primegram to use Aurora</button>
      </div>
    );
  }
  return (
    <>
      <div className="fixed inset-0" onClick={close} aria-hidden />
      <Suspense fallback={null}>
        <SiriAssistant open overlay onClose={close} externalNavigate={nav} onOpenTextChat={() => void open("/")} />
      </Suspense>
    </>
  );
};
export default AssistantOverlay;
