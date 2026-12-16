import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Flag, Share2 } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { useRoles } from "@/hooks/useRole";
import ReportDialog from "@/components/ReportDialog";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { paystackCheckout } from "@/lib/paystackCheckout";
import {
  DONATION_CHOICES, MAX_MESSAGE, MIN_DONATION_KES, adminSetStatus, daysLeftLabel, donationError, donorNames, effectiveStatus, endFundraiser,
  fundraiserError, getFundraiser, kes, listDonors, organizerName, organizerShare, progressPct, shareUrl, type Donor, type Fundraiser,
} from "./fundraisers";

const DonateDialog = ({ f, open, onOpenChange, onDone }: { f: Fundraiser; open: boolean; onOpenChange: (v: boolean) => void; onDone: () => void }) => {
  const [amount, setAmount] = useState<number>(500);
  const [custom, setCustom] = useState("");
  const [method, setMethod] = useState<"mpesa" | "card">("mpesa");
  const [anonymous, setAnonymous] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const value = custom ? Number(custom) : amount;
  const err = donationError(value);

  const pay = async () => {
    if (err) { toast.error(err); return; }
    setBusy(true);
    try {
      await paystackCheckout({ payment_type: "fundraiser", fundraiser_id: f.id, amount_kes: value, method, anonymous, message: message.trim() || undefined });
      toast.success("Thank you for donating 🎉");
      onOpenChange(false);
      onDone();
    } catch (e) { toast.error(fundraiserError(e)); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-white/10 bg-black/70 text-white backdrop-blur-2xl">
        <DialogTitle>Donate</DialogTitle>
        <DialogDescription className="text-white/60">Your donation goes straight to the organizer's payout account. Primegram keeps 10% to cover its costs.</DialogDescription>
        <div className="grid grid-cols-3 gap-2">
          {DONATION_CHOICES.map(a => (
            <button key={a} type="button" aria-pressed={!custom && amount === a} onClick={() => { setAmount(a); setCustom(""); }}
              className={`rounded-xl border px-2 py-2 text-sm ${!custom && amount === a ? "border-violet-400 bg-violet-500/20" : "border-white/10 bg-white/5"}`}>{a.toLocaleString("en-US")} KES</button>
          ))}
        </div>
        <input value={custom} onChange={e => setCustom(e.target.value.replace(/[^0-9.]/g, ""))} inputMode="decimal" aria-label="Custom amount"
          placeholder={`Custom amount (at least ${MIN_DONATION_KES} KES)`} className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400" />
        <div role="group" aria-label="Pay with" className="flex gap-2">
          {(["mpesa", "card"] as const).map(m => (
            <button key={m} type="button" aria-pressed={method === m} onClick={() => setMethod(m)}
              className={`flex-1 rounded-xl border px-3 py-2 text-sm ${method === m ? "border-violet-400 bg-violet-500/20" : "border-white/10 bg-white/5"}`}>{m === "mpesa" ? "M-Pesa" : "Card"}</button>
          ))}
        </div>
        <textarea value={message} maxLength={MAX_MESSAGE} onChange={e => setMessage(e.target.value)} placeholder="Add a message (optional)" aria-label="Message"
          className="h-16 w-full resize-none rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400" />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={anonymous} onChange={e => setAnonymous(e.target.checked)} />Donate anonymously</label>
        {!err && <p className="text-xs text-white/55">The organizer receives about {kes(organizerShare(value))}.</p>}
        <button type="button" disabled={busy || !!err} onClick={() => void pay()} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          {busy ? "Opening payment…" : `Donate ${Number.isFinite(value) && value > 0 ? kes(value) : ""}`}
        </button>
      </DialogContent>
    </Dialog>
  );
};

const FundraiserPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isAdmin } = useRoles();
  const [f, setF] = useState<Fundraiser | null | undefined>(undefined);
  const [organizer, setOrganizer] = useState("");
  const [donors, setDonors] = useState<Donor[]>([]);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [donate, setDonate] = useState(false);
  const [report, setReport] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    const row = await getFundraiser(id);
    setF(row);
    if (!row) return;
    void organizerName(row.organizer_id).then(setOrganizer);
    const list = await listDonors(id).catch(() => []);
    setDonors(list);
    setNames(await donorNames([...new Set(list.map(d => d.donor_id).filter((x): x is string => !!x))]));
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  if (f === undefined) return <p className="p-8 text-center text-sm text-muted-foreground">Loading…</p>;
  if (f === null) return (
    <div className="p-8 text-center">
      <p className="font-semibold text-foreground">This fundraiser isn't available</p>
      <button onClick={() => navigate("/fundraisers")} className="mt-4 rounded-xl bg-secondary px-4 py-2 text-sm font-semibold">See fundraisers</button>
    </div>
  );

  const status = effectiveStatus(f);
  const mine = user?.id === f.organizer_id;
  const pct = progressPct(f.raised_kes, f.goal_kes);
  const share = async () => {
    const url = shareUrl(f.id);
    try { if (navigator.share) await navigator.share({ title: f.title, url }); else { await navigator.clipboard.writeText(url); toast.success("Link copied"); } } catch { /* cancelled */ }
  };
  const act = async (fn: () => Promise<void>, ok: string) => { try { await fn(); toast.success(ok); await load(); } catch (e) { toast.error(fundraiserError(e)); } };

  return (
    <div className="min-h-screen bg-background pb-12">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 truncate text-base font-semibold text-foreground">Fundraiser</h1>
        <button onClick={() => void share()} aria-label="Share"><Share2 className="h-5 w-5" /></button>
        {!mine && <button onClick={() => setReport(true)} aria-label="Report this fundraiser"><Flag className="h-5 w-5" /></button>}
      </div>
      <div className="mx-auto max-w-md space-y-4 p-4">
        <div>
          <h2 className="text-xl font-bold text-foreground">{f.title}</h2>
          <button onClick={() => navigate(`/profile/${f.organizer_id}`)} className="text-sm text-muted-foreground underline">Organized by {organizer || "…"}</button>
        </div>
        <div>
          <div role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Progress" className="h-3 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-2 text-sm text-foreground"><span className="text-lg font-bold">{kes(f.raised_kes)}</span> raised of {kes(f.goal_kes)} · {pct}%</p>
          <p className="text-xs text-muted-foreground">{f.donors_count} {f.donors_count === 1 ? "donor" : "donors"} · {daysLeftLabel(f)}</p>
        </div>
        {status === "active" && !mine && <button onClick={() => setDonate(true)} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground">Donate</button>}
        {status === "ended" && <p className="rounded-xl bg-secondary px-3 py-2 text-sm text-foreground">This fundraiser has ended.</p>}
        {status === "paused" && <p className="rounded-xl bg-amber-500/15 px-3 py-2 text-sm text-amber-200">This fundraiser is paused while the Primegram team reviews it.</p>}
        <p className="whitespace-pre-wrap text-sm text-foreground">{f.story}</p>

        {mine && status === "active" && (
          <button onClick={() => { if (window.confirm("End this fundraiser now? It stops taking donations.")) void act(() => endFundraiser(f.id), "Fundraiser ended"); }} className="rounded-xl bg-secondary px-4 py-2 text-sm font-semibold text-foreground">End fundraiser</button>
        )}
        {isAdmin && (
          <button onClick={() => void act(() => adminSetStatus(f.id, f.status === "paused" ? "active" : "paused"), f.status === "paused" ? "Resumed" : "Paused")} className="rounded-xl bg-amber-500/20 px-4 py-2 text-sm font-semibold text-amber-200">
            {f.status === "paused" ? "Admin: resume" : "Admin: pause"}
          </button>
        )}

        <div>
          <h3 className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">Donors</h3>
          {donors.length === 0 ? <p className="text-sm text-muted-foreground">No donations yet. Be the first.</p> : (
            <ul className="space-y-2">{donors.map((d, i) => (
              <li key={i} className="text-sm text-foreground">
                <span className="font-semibold">{d.donor_id ? names.get(d.donor_id) ?? "Someone" : "Anonymous"}</span> gave {kes(d.amount_kes)}
                {d.message ? <span className="block text-muted-foreground">“{d.message}”</span> : null}
              </li>
            ))}</ul>
          )}
        </div>
      </div>
      <DonateDialog f={f} open={donate} onOpenChange={setDonate} onDone={() => void load()} />
      <ReportDialog open={report} onClose={() => setReport(false)} targetType="user" targetId={f.organizer_id} context={`Fundraiser ${f.id}`} />
    </div>
  );
};

export default FundraiserPage;
