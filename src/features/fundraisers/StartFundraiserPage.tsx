import { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { GOAL_MAX_KES, GOAL_MIN_KES, MAX_DAYS, createFundraiser, fundraiserError, getEligibility, validateForm, type FormInput } from "./fundraisers";

const StartFundraiserPage = () => {
  const navigate = useNavigate();
  const [blocked, setBlocked] = useState<string | null | undefined>(undefined);
  const [f, setF] = useState<FormInput>({ title: "", story: "", goal: "", days: "30" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { void getEligibility().then(setBlocked).catch(e => { setBlocked(fundraiserError(e)); }); }, []);

  const err = validateForm(f);
  const submit = async () => {
    if (err) { toast.error(err); return; }
    setBusy(true);
    try { const id = await createFundraiser(f); toast.success("Your fundraiser is live"); navigate(`/fundraisers/${id}`, { replace: true }); }
    catch (e) { toast.error(fundraiserError(e)); } finally { setBusy(false); }
  };
  const input = "w-full rounded-xl border border-border/40 bg-secondary/40 px-3 py-2 text-sm text-foreground outline-none focus:border-primary";

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-base font-semibold text-foreground">Start a fundraiser</h1>
      </div>
      <div className="mx-auto max-w-md space-y-3 p-4">
        {blocked === undefined && <p className="py-10 text-center text-sm text-muted-foreground">Checking…</p>}
        {blocked && <p role="alert" className="rounded-xl bg-amber-500/15 px-3 py-3 text-sm text-amber-200">{blocked}</p>}
        {blocked === null && (
          <>
            <p className="text-sm text-muted-foreground">Donations are paid by card or M-Pesa straight to your payout account. Primegram keeps 10%. You can end it at any time, and the Primegram team can pause it if it is reported.</p>
            <label className="block text-sm text-foreground">Title
              <input className={input} maxLength={80} value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
            <label className="block text-sm text-foreground">Your story
              <textarea className={`${input} h-36 resize-none`} maxLength={2000} value={f.story} onChange={e => setF({ ...f, story: e.target.value })} /></label>
            <label className="block text-sm text-foreground">Goal (KES, {GOAL_MIN_KES.toLocaleString("en-US")} to {GOAL_MAX_KES.toLocaleString("en-US")})
              <input className={input} inputMode="numeric" value={f.goal} onChange={e => setF({ ...f, goal: e.target.value.replace(/[^0-9]/g, "") })} /></label>
            <label className="block text-sm text-foreground">Days to run (1 to {MAX_DAYS})
              <input className={input} inputMode="numeric" value={f.days} onChange={e => setF({ ...f, days: e.target.value.replace(/[^0-9]/g, "") })} /></label>
            <button disabled={busy || !!err} onClick={() => void submit()} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Starting…" : "Start fundraiser"}</button>
          </>
        )}
      </div>
    </div>
  );
};

export default StartFundraiserPage;
