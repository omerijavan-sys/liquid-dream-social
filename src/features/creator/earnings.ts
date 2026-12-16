import { rpc, table } from "../shared/ui";

export type EarningRow = { day: string; kind: string; gross_kes: number; net_kes: number; fee_kes: number; n: number };
export type Receipt = { reference: string; payment_type: string; item: string | null; gross_kes: number; creator_net_kes: number; created_at: string };

export const RANGES = [7, 30, 90] as const;

export const KIND_LABEL: Record<string, string> = {
  tip: "Tips", subscription: "Subscriptions", gift: "Live gifts", fundraiser: "Fundraisers", ppv: "Paid unlocks", wallet_tip: "Wallet tips",
};
export const kindLabel = (k: string): string => KIND_LABEL[k] ?? k.replace(/_/g, " ");

export const kes = (n: number): string => `KES ${Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const round2 = (n: number): number => Math.round(n * 100) / 100;

export type Summary = { gross: number; net: number; fee: number; count: number; byKind: { kind: string; gross: number; net: number; n: number }[] };

/** Totals for the whole range, and per kind (biggest earner first). */
export const summarize = (rows: EarningRow[]): Summary => {
  const by = new Map<string, { kind: string; gross: number; net: number; n: number }>();
  let gross = 0, net = 0, fee = 0, count = 0;
  for (const r of rows) {
    const g = num(r.gross_kes), nt = num(r.net_kes), f = num(r.fee_kes), n = num(r.n);
    gross += g; net += nt; fee += f; count += n;
    const k = by.get(r.kind) ?? { kind: r.kind, gross: 0, net: 0, n: 0 };
    k.gross += g; k.net += nt; k.n += n; by.set(r.kind, k);
  }
  return { gross: round2(gross), net: round2(net), fee: round2(fee), count, byKind: [...by.values()].map(k => ({ ...k, gross: round2(k.gross), net: round2(k.net) })).sort((a, b) => b.net - a.net) };
};

const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** One bar per day for the last `days` days, with 0 for days with no earnings. Oldest first. */
export const dailySeries = (rows: EarningRow[], days: number, now = new Date()): { day: string; net: number }[] => {
  const totals = new Map<string, number>();
  for (const r of rows) totals.set(String(r.day).slice(0, 10), (totals.get(String(r.day).slice(0, 10)) ?? 0) + num(r.net_kes));
  const out: { day: string; net: number }[] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const key = dayKey(d);
    out.push({ day: key, net: round2(totals.get(key) ?? 0) });
  }
  return out;
};

export const loadEarnings = async (days: number): Promise<EarningRow[]> => {
  const { data, error } = await rpc<EarningRow[]>("creator_earnings", { _days: days });
  if (error) throw new Error(error.message);
  return (data ?? []).map(r => ({ ...r, gross_kes: num(r.gross_kes), net_kes: num(r.net_kes), fee_kes: num(r.fee_kes), n: num(r.n) }));
};

/** The receipts that name this creator (anonymous fundraiser donations are in the totals but not listed here). */
export const loadReceipts = async (userId: string, limit = 30): Promise<Receipt[]> => {
  const { data, error } = await table("transactions")
    .select("reference, payment_type, item, gross_kes, creator_net_kes, created_at")
    .eq("creator_id", userId).eq("status", "success").neq("payment_type", "topup")
    .order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Receipt[]).map(r => ({ ...r, gross_kes: num(r.gross_kes), creator_net_kes: num(r.creator_net_kes) }));
};
