import { isPlayBuild } from "@/utils/playStore";
import { useEffect, useState } from "react";
import { Loader2, Smartphone, CreditCard, CheckCircle2, Coins } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { TIP_AMOUNTS, TIP_MIN, tipFee, tipNet, SUBSCRIPTION_FEE } from "@/lib/extreme";
import { COIN_KES, COIN_PACKS } from "@/lib/coins";
import { paystackCheckout } from "@/lib/paystackCheckout";

export { pollLedger } from "@/lib/paystackCheckout";

export type PayMode = "tip" | "subscription" | "topup";
type Method = "mpesa" | "card";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: PayMode;
  creatorId?: string;
  creatorName?: string;
  /** Required for subscriptions: the creator's monthly price (enforced again on the server). */
  price?: number;
  trackId?: string;
  onSuccess?: () => void;
}

const TITLES: Record<PayMode, string> = { tip: "Send a tip", subscription: "Subscribe", topup: "Buy Prime Coins" };

/**
 * Tips and creator subscriptions are paid by M-Pesa or card and settle straight to the creator's
 * M-Pesa or bank through Paystack. Top-ups buy Prime Coins (1 coin = 50 KES), which can't be withdrawn.
 */
const TipAndSubscribeModal = ({ open, onOpenChange, mode, creatorId, creatorName, price, trackId, onSuccess }: Props) => {
  const [method, setMethod] = useState<Method>("mpesa");
  const [amount, setAmount] = useState<number>(mode === "topup" ? 5 : TIP_MIN);
  const [custom, setCustom] = useState("");
  const [saveCard, setSaveCard] = useState(true);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!open) return;
    setDone(false);
    setMethod("mpesa");
    setAmount(mode === "topup" ? 5 : TIP_MIN);
    setCustom("");
  }, [open, mode]);

  // Top-ups are counted in coins, tips in KES.
  const picked = custom ? Number(custom) : amount;
  const value = mode === "subscription" ? price ?? 0 : mode === "topup" ? Math.floor(picked) * COIN_KES : picked;
  const fee = mode === "tip" ? tipFee(value) : Math.round(value * SUBSCRIPTION_FEE * 100) / 100;
  const net = mode === "tip" ? tipNet(value) : Math.round((value - fee) * 100) / 100;

  const pay = async () => {
    if (mode === "tip" && (!Number.isFinite(value) || value < TIP_MIN)) { toast.error(`The smallest tip is ${TIP_MIN} KES`); return; }
    if (mode === "topup" && (!Number.isFinite(value) || value < COIN_KES)) { toast.error("Buy at least 1 Prime Coin"); return; }
    if (mode === "subscription" && !(value > 0)) { toast.error("This creator hasn't set a price"); return; }
    setBusy(true);
    try {
      await paystackCheckout({
        payment_type: mode, amount_kes: value, creator_id: creatorId, track_id: trackId, method,
        add_card: mode === "topup" && method === "card" && saveCard,
      });
      setDone(true);
      toast.success(mode === "topup" ? `${value / COIN_KES} Prime Coins added` : mode === "tip" ? "Tip sent 🎉" : "Subscription unlocked 🎉");
      onSuccess?.();
      window.dispatchEvent(new Event("wallet:refresh"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Payment failed");
    } finally { setBusy(false); }
  };

  const choices: readonly number[] = mode === "topup" ? COIN_PACKS : TIP_AMOUNTS;

  if (isPlayBuild()) return null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="border-white/10 bg-black/70 text-white backdrop-blur-2xl">
        <DialogTitle>{TITLES[mode]}{creatorName && mode !== "topup" ? ` · ${creatorName}` : ""}</DialogTitle>
        {done ? (
          <div className="flex flex-col items-center gap-3 py-6">
            <CheckCircle2 className="h-12 w-12 text-emerald-400" />
            <p className="text-sm">All done. Thank you!</p>
            <button className="depth-press rounded-xl bg-white/10 px-5 py-2 text-sm" onClick={() => onOpenChange(false)}>Close</button>
          </div>
        ) : (
          <div className="space-y-4">
            {mode !== "subscription" && (
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-2">
                  {choices.map((a) => (
                    <button key={a} onClick={() => { setAmount(a); setCustom(""); }}
                      className={`depth-press flex items-center justify-center gap-1 rounded-xl border px-2 py-2 text-sm ${!custom && amount === a ? "border-violet-400 bg-violet-500/20" : "border-white/10 bg-white/5"}`}>
                      {mode === "topup" ? <><Coins className="h-3.5 w-3.5 text-amber-300" />{a}</> : `${a.toLocaleString()} KES`}
                    </button>
                  ))}
                </div>
                <input value={custom} onChange={(e) => setCustom(e.target.value.replace(mode === "topup" ? /[^0-9]/g : /[^0-9.]/g, ""))}
                  inputMode={mode === "topup" ? "numeric" : "decimal"}
                  placeholder={mode === "topup" ? "Number of coins" : `Custom amount (at least ${TIP_MIN} KES)`}
                  className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm outline-none focus:border-violet-400" />
              </div>
            )}
            {mode === "subscription" && <p className="text-3xl font-bold">{(price ?? 0).toLocaleString()} <span className="text-base font-normal text-white/60">KES / month</span></p>}

            <div className="grid grid-cols-2 gap-2">
              {([["mpesa", "M-Pesa", Smartphone], ["card", "Card", CreditCard]] as const).map(([id, label, Icon]) => (
                <button key={id} onClick={() => setMethod(id)}
                  className={`depth-press flex items-center justify-center gap-2 rounded-xl border px-2 py-3 text-xs ${method === id ? "border-violet-400 bg-violet-500/20" : "border-white/10 bg-white/5"}`}>
                  <Icon className="h-4 w-4" />{label}
                </button>
              ))}
            </div>

            {mode === "topup" && method === "card" && (
              <label className="flex items-center gap-2 text-xs text-white/75">
                <input type="checkbox" checked={saveCard} onChange={(e) => setSaveCard(e.target.checked)} className="accent-violet-500" />
                Save this card for Premium and future payments
              </label>
            )}
            {mode === "topup" && (
              <p className="text-xs text-white/60">1 Prime Coin = {COIN_KES} KES. Coins are spent inside Primegram (boosts, reveals, Premium) and can't be withdrawn.</p>
            )}
            {mode === "tip" && (
              <p className="text-xs text-white/60">{creatorName ?? "The creator"} gets {net.toLocaleString()} KES straight to their M-Pesa or bank; Primegram keeps {fee.toLocaleString()} KES (5 of every 50).</p>
            )}
            {mode === "subscription" && (
              <p className="text-xs text-white/60">Paid to {creatorName ?? "the creator"}'s M-Pesa or bank: they get {net.toLocaleString()} KES (85%, Paystack's fee comes from this share); Primegram keeps {fee.toLocaleString()} KES.</p>
            )}

            <button disabled={busy} onClick={() => void pay()}
              className="depth-press flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-sm font-bold text-white disabled:opacity-60"
              style={{ background: "linear-gradient(135deg,#ef4444,#7c4dff 55%,#22c55e)" }}>
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === "topup" ? `Buy ${value / COIN_KES || 0} coins` : mode === "tip" ? "Send tip" : "Subscribe"} · {Number.isFinite(value) ? value.toLocaleString() : 0} KES
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default TipAndSubscribeModal;
