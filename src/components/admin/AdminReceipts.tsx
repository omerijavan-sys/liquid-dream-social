import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export type AdminReceipt = {
  reference: string; kind: string; item: string; amount: number; primegram_kes: number; creator_kes: number;
  processor_fee_kes: number; channel: string; status: string; at: string; payer: string | null; creator: string | null;
};

const KINDS: [string, string][] = [["", "All"], ["premium", "Premium"], ["topup", "Prime Coins"], ["tip", "Tips"], ["subscription", "Creator subs"], ["group_verify", "Groups"]];
const kes = (n: number) => `KES ${Number(n ?? 0).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;
const CHANNEL: Record<string, string> = { mobile_money: "M-Pesa (Paystack)", card: "Card (Paystack)", mpesa: "M-Pesa (Primegram till)", prime_coins: "Prime Coins", paystack: "Paystack" };

/** Every payment taken into Primegram's official accounts, with a printable receipt for each. */
const AdminReceipts = ({ glass }: { glass: string }) => {
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState<AdminReceipt | null>(null);
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "receipts", kind],
    queryFn: async (): Promise<AdminReceipt[]> => {
      const { data, error } = await supabase.rpc("admin_receipts" as never, { _limit: 300, _offset: 0, _kind: kind || null } as never);
      if (error) throw error;
      return (data as unknown as AdminReceipt[]) ?? [];
    },
  });
  const rows = data ?? [];
  const total = rows.reduce((n, r) => n + Number(r.amount), 0);
  const kept = rows.reduce((n, r) => n + Number(r.primegram_kes), 0);

  const print = (r: AdminReceipt) => {
    const w = window.open("", "_blank", "width=420,height=640");
    if (!w) return;
    const line = (k: string, v: string) => `<tr><td style="color:#666;padding:4px 0">${k}</td><td style="text-align:right;padding:4px 0">${v}</td></tr>`;
    const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
    w.document.write(`<!doctype html><title>Receipt ${esc(r.reference)}</title><body style="font-family:system-ui;padding:24px;max-width:360px;margin:auto">
      <h2 style="margin:0">Primegram</h2><p style="color:#666;margin:4px 0 16px">Payment receipt</p>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
      ${line("Reference", esc(r.reference))}${line("Date", new Date(r.at).toLocaleString())}${line("Item", esc(r.item))}
      ${line("Paid by", "@" + esc(r.payer ?? "unknown"))}${r.creator ? line("Creator", "@" + esc(r.creator)) : ""}
      ${line("Method", esc(CHANNEL[r.channel] ?? r.channel))}${line("Status", esc(r.status))}
      <tr><td colspan="2"><hr></td></tr>
      ${line("Amount", kes(r.amount))}${line("Primegram", kes(r.primegram_kes))}${r.creator ? line("Creator share", kes(r.creator_kes)) : ""}${Number(r.processor_fee_kes) ? line("Processor fee", kes(r.processor_fee_kes)) : ""}
      </table><script>print()</script></body>`);
    w.document.close();
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {KINDS.map(([k, l]) => <Button key={k} size="sm" variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)}>{l}</Button>)}
      </div>
      <Card className={glass}><CardContent className="grid grid-cols-3 gap-3 p-4 text-sm">
        <div><p className="text-xs text-muted-foreground">Receipts</p><p className="font-semibold">{rows.length}</p></div>
        <div><p className="text-xs text-muted-foreground">Paid in</p><p className="font-semibold">{kes(total)}</p></div>
        <div><p className="text-xs text-muted-foreground">Primegram kept</p><p className="font-semibold">{kes(kept)}</p></div>
      </CardContent></Card>
      {isLoading && <div className="flex justify-center p-6"><Loader2 className="h-5 w-5 animate-spin" /></div>}
      {error && <p className="text-sm text-destructive">{(error as Error).message}</p>}
      {rows.map((r) => (
        <button key={`${r.kind}-${r.reference}`} onClick={() => setOpen(r)} className={`flex w-full items-center gap-3 rounded-xl border p-3 text-left ${glass}`}>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{r.item}</p>
            <p className="truncate text-xs text-muted-foreground">@{r.payer ?? "unknown"}{r.creator ? ` → @${r.creator}` : ""} · {CHANNEL[r.channel] ?? r.channel} · {new Date(r.at).toLocaleString()}</p>
          </div>
          <span className="shrink-0 text-sm font-semibold">{kes(r.amount)}</span>
        </button>
      ))}
      {!isLoading && !rows.length && <p className="p-6 text-center text-sm text-muted-foreground">No receipts yet.</p>}
      <Dialog open={!!open} onOpenChange={(o) => { if (!o) setOpen(null); }}>
        <DialogContent>
          <DialogTitle>Receipt</DialogTitle>
          {open && (
            <div className="space-y-1 text-sm">
              {([
                ["Reference", open.reference], ["Date", new Date(open.at).toLocaleString()], ["Item", open.item],
                ["Paid by", `@${open.payer ?? "unknown"}`], ...(open.creator ? [["Creator", `@${open.creator}`]] : []),
                ["Method", CHANNEL[open.channel] ?? open.channel], ["Status", open.status], ["Amount", kes(open.amount)],
                ["Primegram", kes(open.primegram_kes)], ...(open.creator ? [["Creator share", kes(open.creator_kes)]] : []),
                ...(Number(open.processor_fee_kes) ? [["Processor fee", kes(open.processor_fee_kes)]] : []),
              ] as [string, string][]).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4"><span className="text-muted-foreground">{k}</span><span className="break-all text-right">{v}</span></div>
              ))}
              <Button className="mt-3 w-full" onClick={() => print(open)}><Printer className="mr-2 h-4 w-4" />Print receipt</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminReceipts;
