import { useEffect, useState } from "react";
import { ArrowLeft, HeartHandshake } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { daysLeftLabel, effectiveStatus, fundraiserError, kes, listFundraisers, progressPct, type Fundraiser } from "./fundraisers";

const Card = ({ f, onOpen }: { f: Fundraiser; onOpen: () => void }) => (
  <button onClick={onOpen} className="block w-full rounded-2xl border border-border/40 bg-card/40 p-4 text-left">
    <p className="font-semibold text-foreground">{f.title}</p>
    <div role="progressbar" aria-valuenow={progressPct(f.raised_kes, f.goal_kes)} aria-valuemin={0} aria-valuemax={100} aria-label={`Progress for ${f.title}`} className="my-2 h-2 overflow-hidden rounded-full bg-secondary">
      <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-cyan-400" style={{ width: `${progressPct(f.raised_kes, f.goal_kes)}%` }} />
    </div>
    <p className="text-xs text-muted-foreground">{kes(f.raised_kes)} of {kes(f.goal_kes)} · {daysLeftLabel(f)}</p>
  </button>
);

const FundraisersPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [rows, setRows] = useState<Fundraiser[] | null>(null);
  useEffect(() => { void listFundraisers().then(setRows).catch(e => { toast.error(fundraiserError(e)); setRows([]); }); }, []);

  const mine = (rows ?? []).filter(f => f.organizer_id === user?.id);
  const others = (rows ?? []).filter(f => f.organizer_id !== user?.id && effectiveStatus(f) === "active");

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Fundraisers</h1>
        <button onClick={() => navigate("/fundraisers/new")} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">Start one</button>
      </div>
      <div className="mx-auto max-w-md space-y-3 p-4">
        {rows === null && <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p>}
        {rows && rows.length === 0 && (
          <div className="py-16 text-center">
            <HeartHandshake className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <p className="font-semibold text-foreground">No fundraisers yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Adults with payouts set up can start one.</p>
          </div>
        )}
        {mine.length > 0 && <h2 className="text-xs uppercase tracking-wider text-muted-foreground">Yours</h2>}
        {mine.map(f => <Card key={f.id} f={f} onOpen={() => navigate(`/fundraisers/${f.id}`)} />)}
        {others.length > 0 && <h2 className="pt-2 text-xs uppercase tracking-wider text-muted-foreground">Raising now</h2>}
        {others.map(f => <Card key={f.id} f={f} onOpen={() => navigate(`/fundraisers/${f.id}`)} />)}
      </div>
    </div>
  );
};

export default FundraisersPage;
