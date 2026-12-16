import { useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { appealError, appealMessage, loadMyAppeals, STATUS_LABEL, submitAppeal, type Appeal } from "@/features/safety/appeals";

/** Locks suspended accounts out of the app with a clear message and a way to appeal. */
const BanGate = () => {
  const { user, signOut } = useAuth() as { user: { id: string } | null; signOut?: () => Promise<void> };
  const [banned, setBanned] = useState(false);
  const [appeal, setAppeal] = useState<Appeal | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!user) { setBanned(false); return; }
    let cancelled = false;
    void supabase.rpc("am_i_banned" as never).then(({ data }) => { if (!cancelled) setBanned(data === true); });
    return () => { cancelled = true; };
  }, [user]);
  useEffect(() => {
    if (!banned) return;
    void loadMyAppeals().then(list => setAppeal(list.find(a => a.kind === "ban") ?? null)).catch(() => undefined);
  }, [banned]);
  if (!banned) return null;

  const send = async () => {
    const problem = appealError(text);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try { await submitAppeal("ban", null, text); toast.success("Appeal sent"); setAppeal((await loadMyAppeals()).find(a => a.kind === "ban") ?? null); }
    catch (e) { toast.error(appealMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[300] flex flex-col items-center justify-center gap-4 bg-[#07070a] p-8 text-center text-white">
      <p className="text-2xl font-bold">Account suspended</p>
      <p className="max-w-sm text-sm text-white/70">Your account was suspended for breaking the Primegram X community rules. If you think this is a mistake, you can appeal below and a person will review it.</p>
      {appeal ? (
        <div className="max-w-sm rounded-xl bg-white/10 p-3 text-sm">
          <p className="font-semibold">{STATUS_LABEL[appeal.status]}</p>
          {appeal.reply && <p className="mt-1 text-white/70">{appeal.reply}</p>}
        </div>
      ) : (
        <div className="w-full max-w-sm space-y-2">
          <textarea value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={3} placeholder="Tell us what happened" aria-label="Appeal message" className="w-full rounded-xl bg-white/10 p-3 text-sm text-white outline-none placeholder:text-white/40" />
          <button disabled={busy} onClick={() => void send()} className="w-full rounded-full bg-white px-6 py-2.5 text-sm font-bold text-black disabled:opacity-50">Appeal this decision</button>
        </div>
      )}
      <button onClick={() => void (signOut ? signOut() : supabase.auth.signOut())} className="rounded-full bg-rose-600 px-6 py-2.5 text-sm font-bold">Sign out</button>
    </div>
  );
};
export default BanGate;
