import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { APPEAL_WINDOW_DAYS, STATUS_LABEL, appealError, appealMessage, byAuroraAI, canAppealRemoval, loadMyAppeals, loadMyRemovals, removedThing, removedWords, submitAppeal, type Appeal, type RemovalAction } from "./appeals";

/** Content we removed, with the reason, and a way to ask for a second look. */
const AppealsPage = () => {
  const navigate = useNavigate();
  const [actions, setActions] = useState<RemovalAction[] | null>(null);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const [a, p] = await Promise.all([loadMyRemovals(), loadMyAppeals()]); setActions(a); setAppeals(p); }
    catch (e) { toast.error(appealMessage(e)); setActions([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const send = async (id: string) => {
    const problem = appealError(text);
    if (problem) { toast.error(problem); return; }
    setBusy(true);
    try { await submitAppeal("removal", id, text); toast.success("Appeal sent"); setOpen(null); setText(""); await load(); }
    catch (e) { toast.error(appealMessage(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Appeals</h1>
      </div>
      <div className="mx-auto max-w-md space-y-3 p-4">
        <p className="text-xs text-muted-foreground">If we or Aurora AI removed something of yours by mistake, tell us why. A person reviews it. You can appeal within {APPEAL_WINDOW_DAYS} days, once per removal.</p>
        {actions === null ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>
          : actions.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">Nothing of yours has been removed.</p>
          : actions.map(a => {
            const appeal = appeals.find(p => p.action_id === a.id);
            return (
              <div key={a.id} className="space-y-2 rounded-2xl border border-border/40 bg-card/40 p-3">
                <p className="text-sm font-semibold text-foreground">{byAuroraAI(a.reason) ? "Aurora AI removed your " : "Your "}{removedThing(a.source_table)}{byAuroraAI(a.reason) ? "" : " was removed"}</p>
                {removedWords(a) && <p className="truncate text-xs text-muted-foreground">“{removedWords(a)}”</p>}
                <p className="text-xs text-muted-foreground">Reason: {byAuroraAI(a.reason) ? a.reason.slice("Aurora AI: ".length) : a.reason}</p>
                {a.restored && <p className="text-xs font-semibold text-emerald-400">Restored</p>}
                {appeal && (
                  <div className="rounded-lg bg-secondary/50 p-2 text-xs">
                    <p className="font-semibold text-foreground">{STATUS_LABEL[appeal.status]}</p>
                    {appeal.reply && <p className="mt-1 text-muted-foreground">{appeal.reply}</p>}
                  </div>
                )}
                {canAppealRemoval(a, appeals) && (open === a.id ? (
                  <div className="space-y-2">
                    <textarea value={text} onChange={e => setText(e.target.value)} maxLength={1000} rows={3} placeholder="Why should we put it back?" aria-label="Appeal message" className="w-full rounded-lg bg-secondary/50 p-2 text-sm outline-none" />
                    <div className="flex gap-2">
                      <button disabled={busy} onClick={() => void send(a.id)} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">Send appeal</button>
                      <button onClick={() => { setOpen(null); setText(""); }} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold">Cancel</button>
                    </div>
                  </div>
                ) : <button onClick={() => { setOpen(a.id); setText(""); }} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold">Appeal</button>)}
              </div>
            );
          })}
      </div>
    </div>
  );
};

export default AppealsPage;
