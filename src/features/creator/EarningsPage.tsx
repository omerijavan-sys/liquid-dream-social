import { useEffect, useMemo, useState } from "react";
import { trackEvent } from "@/utils/telemetry";
import { ArrowLeft, Wallet } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { RANGES, dailySeries, kes, kindLabel, loadEarnings, loadReceipts, summarize, type EarningRow, type Receipt } from "./earnings";

const EarningsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [days, setDays] = useState<number>(30);
  const [rows, setRows] = useState<EarningRow[] | null>(null);
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  useEffect(() => { trackEvent("earnings_view"); }, []);

  useEffect(() => {
    setRows(null);
    let dead = false;
    void loadEarnings(days).then(r => { if (!dead) setRows(r); }).catch(e => { if (!dead) { toast.error(e instanceof Error ? e.message : "Couldn't load earnings"); setRows([]); } });
    return () => { dead = true; };
  }, [days]);
  useEffect(() => {
    if (!user) return;
    void loadReceipts(user.id).then(setReceipts).catch(() => setReceipts([]));
  }, [user]);

  const summary = useMemo(() => summarize(rows ?? []), [rows]);
  const series = useMemo(() => dailySeries(rows ?? [], days), [rows, days]);

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Earnings</h1>
      </div>
      <div className="mx-auto max-w-md space-y-4 p-4">
        <div className="flex gap-2" role="group" aria-label="Time range">
          {RANGES.map(d => (
            <button key={d} onClick={() => setDays(d)} aria-pressed={days === d} className={`rounded-full px-3 py-1 text-xs font-semibold ${days === d ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>{d} days</button>
          ))}
        </div>

        {rows === null ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p> : (
          <>
            <div className="rounded-2xl border border-border/40 bg-card/40 p-4">
              <p className="text-xs uppercase tracking-wider text-muted-foreground">You earned</p>
              <p className="mt-1 text-3xl font-bold tabular-nums text-foreground" data-testid="net-total">{kes(summary.net)}</p>
              <p className="mt-1 text-xs text-muted-foreground">{summary.count} payment{summary.count === 1 ? "" : "s"} · {kes(summary.gross)} paid by fans · {kes(summary.fee)} Primegram fee</p>
              <div className="mt-3 h-28" aria-hidden>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={series}>
                    <XAxis dataKey="day" hide />
                    <Tooltip formatter={(v: number) => [kes(v), "Earned"]} labelFormatter={(l: string) => l} contentStyle={{ background: "#09090B", border: "1px solid rgba(255,255,255,.1)", borderRadius: 8, fontSize: 12 }} />
                    <Bar dataKey="net" fill="#34d399" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {summary.byKind.length === 0 ? (
              <div className="py-8 text-center">
                <Wallet className="mx-auto mb-2 h-7 w-7 text-muted-foreground" />
                <p className="font-semibold text-foreground">Nothing earned in the last {days} days</p>
                <p className="mt-1 text-sm text-muted-foreground">Tips, subscriptions, gifts and fundraisers show up here.</p>
              </div>
            ) : (
              <div className="rounded-2xl border border-border/40 bg-card/40 p-4">
                <h2 className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">Where it came from</h2>
                <ul className="space-y-2">
                  {summary.byKind.map(k => (
                    <li key={k.kind} className="flex items-center justify-between text-sm">
                      <span className="text-foreground">{kindLabel(k.kind)} <span className="text-xs text-muted-foreground">· {k.n}</span></span>
                      <span className="font-semibold tabular-nums text-foreground">{kes(k.net)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}

        <div className="rounded-2xl border border-border/40 bg-card/40 p-4">
          <h2 className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">Recent payments</h2>
          {receipts === null && <p className="text-sm text-muted-foreground">Loading…</p>}
          {receipts && receipts.length === 0 && <p className="text-sm text-muted-foreground">No payments yet.</p>}
          <ul className="divide-y divide-border/30">
            {(receipts ?? []).map(r => (
              <li key={r.reference} className="flex items-center justify-between py-2 text-sm">
                <span className="min-w-0">
                  <span className="block truncate text-foreground">{r.item || kindLabel(r.payment_type)}</span>
                  <span className="text-xs text-muted-foreground">{new Date(r.created_at).toLocaleDateString()}</span>
                </span>
                <span className="font-semibold tabular-nums text-foreground">+{kes(r.creator_net_kes)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-muted-foreground">Money goes straight to the payout account you set up, so Primegram doesn&apos;t hold it. Check your M-Pesa or bank for settlement. Anonymous fundraiser donations count in your totals but aren&apos;t listed here, to keep donors private.</p>
        </div>
      </div>
    </div>
  );
};

export default EarningsPage;
