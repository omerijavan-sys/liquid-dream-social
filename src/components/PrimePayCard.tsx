import { ArrowRight, Send, Smartphone, Gift } from "lucide-react";
import { openPrimePay } from "@/lib/primePay";

/** Wallet tab: Prime Pay, the KES wallet shared by Primegram and XORA. Separate from Prime Coins. */
export default function PrimePayCard() {
  return (
    <button onClick={() => void openPrimePay("/")}
      className="depth-press relative z-10 w-full overflow-hidden rounded-3xl border border-emerald-500/30 bg-[radial-gradient(120%_120%_at_0%_0%,rgba(16,185,129,.25),transparent_55%),radial-gradient(120%_120%_at_100%_100%,rgba(245,180,0,.2),transparent_55%)] p-5 text-left">
      <div className="flex items-center gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-black text-lg font-black text-emerald-400 shadow-[0_0_20px_rgba(52,211,153,.5)]">P</span>
        <div className="min-w-0 flex-1">
          <p className="font-bold tracking-wide text-foreground">PRIME PAY</p>
          <p className="text-xs text-muted-foreground">Your KES wallet for Primegram and XORA</p>
        </div>
        <ArrowRight className="h-5 w-5 text-emerald-400" />
      </div>
      <div className="mt-4 flex gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><Send className="h-3.5 w-3.5" /> Send by @username</span>
        <span className="flex items-center gap-1"><Gift className="h-3.5 w-3.5" /> Tip</span>
        <span className="flex items-center gap-1"><Smartphone className="h-3.5 w-3.5" /> M-Pesa</span>
      </div>
    </button>
  );
}
