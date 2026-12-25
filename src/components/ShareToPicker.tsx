import { useEffect, useMemo, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { rememberedPicks, targetKey, useShareTargets, type AppKey, type ShareTarget } from "@/lib/accountsCenter";

const APP_TINT: Record<AppKey, string> = {
  primegram: "from-fuchsia-500 to-orange-400",
  xora: "from-zinc-200 to-zinc-500",
  pixel: "from-pink-500 to-amber-400",
  nuron: "from-cyan-400 to-violet-500",
};

/**
 * "Also share to" list for a new post: this account's and linked accounts' profiles in the other apps.
 * Nothing is ticked unless the person ticked it before. The parent sends the picks after the post is saved.
 */
export default function ShareToPicker({ disabledReason, onChange }: { disabledReason?: string | null; onChange: (picks: ShareTarget[]) => void }) {
  const navigate = useNavigate();
  const targets = useShareTargets();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(rememberedPicks()));
  const usable = useMemo(() => targets.filter((t) => !t.blocked), [targets]);

  useEffect(() => {
    onChange(disabledReason ? [] : usable.filter((t) => picked.has(targetKey(t))));
  }, [usable, picked, disabledReason, onChange]);

  if (!targets.length) {
    return (
      <button type="button" onClick={() => navigate("/accounts-center")} className="depth-press w-full liquid-glass rounded-xl px-4 py-3 text-left flex items-center gap-3">
        <Link2 className="w-4 h-4 text-primary" />
        <span className="text-sm text-foreground flex-1">Link your XORA, PIXEL and Nuron accounts to post there too</span>
      </button>
    );
  }

  const toggle = (t: ShareTarget) => {
    if (t.blocked || disabledReason) return;
    setPicked((cur) => {
      const next = new Set(cur);
      const k = targetKey(t);
      if (next.has(k)) next.delete(k); else next.add(k);
      return next;
    });
  };

  return (
    <div className="liquid-glass rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-foreground">Also share to</span>
        <button type="button" onClick={() => navigate("/accounts-center")} className="text-xs text-primary">Accounts Center</button>
      </div>
      {disabledReason && <p className="text-xs text-muted-foreground">{disabledReason}</p>}
      {targets.map((t) => {
        const on = !disabledReason && !t.blocked && picked.has(targetKey(t));
        return (
          <button
            key={targetKey(t)}
            type="button"
            onClick={() => toggle(t)}
            disabled={!!t.blocked || !!disabledReason}
            aria-pressed={on}
            className="w-full flex items-center gap-3 rounded-lg px-2 py-2 text-left disabled:opacity-50 hover:bg-white/5"
          >
            <span className={`relative w-9 h-9 shrink-0 rounded-full bg-gradient-to-br ${APP_TINT[t.app]} p-[2px]`}>
              {t.avatar
                ? <img src={t.avatar} alt="" className="w-full h-full rounded-full object-cover bg-background" />
                : <span className="w-full h-full rounded-full bg-background grid place-items-center text-xs font-bold text-foreground">{(t.name || t.handle || "?").slice(0, 1).toUpperCase()}</span>}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-sm text-foreground truncate">{t.app_label}{t.handle ? ` · @${t.handle}` : ""}</span>
              <span className="block text-xs text-muted-foreground truncate">{t.blocked ?? (t.app === "nuron" ? "As a 24-hour text status" : t.is_me ? "This account" : "Linked account")}</span>
            </span>
            <span className={`w-5 h-5 rounded-md border grid place-items-center ${on ? "bg-primary border-primary" : "border-white/30"}`}>
              {on && <Check className="w-3.5 h-3.5 text-primary-foreground" />}
            </span>
          </button>
        );
      })}
    </div>
  );
}
