import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { useAuth } from "@/contexts/AuthContext";
import { DEFAULT_PREFS, KINDS, loadPrefs, savePrefs, withKind, type Prefs } from "./prefs";

const card = "liquid-glass relative z-10 rounded-2xl p-4";

/** Per-kind switches. Muting stops both the alert in the app and the phone push. */
const NotificationPrefsPanel = () => {
  const { user } = useAuth();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  useEffect(() => {
    if (!user) return;
    void loadPrefs(user.id).then(setPrefs).catch(() => setPrefs(DEFAULT_PREFS));
  }, [user]);

  const change = async (patch: Partial<Prefs>) => {
    if (!user || !prefs) return;
    const before = prefs;
    setPrefs({ ...prefs, ...patch });
    try { await savePrefs(user.id, patch); }
    catch { setPrefs(before); toast.error("Couldn't save"); }
  };

  if (!prefs) return <p className="py-4 text-center text-sm text-muted-foreground">Loading…</p>;
  return (
    <div className="space-y-3">
      <div className={card}>
        <p className="text-sm font-semibold text-foreground">What you hear about</p>
        <p className="mb-2 text-xs text-muted-foreground">Turn a kind off to stop both the alert and the phone push. Security alerts always come through.</p>
        {KINDS.map(k => (
          <div key={k.key} className="flex items-center justify-between gap-3 border-t border-white/10 py-2 first:border-0">
            <span><span className="block text-sm text-foreground">{k.label}</span><span className="block text-xs text-muted-foreground">{k.hint}</span></span>
            <Switch checked={!prefs.muted.includes(k.key)} onCheckedChange={(on) => void change({ muted: withKind(prefs.muted, k.key, on) })} aria-label={k.label} />
          </div>
        ))}
      </div>
      <div className={`${card} flex items-center justify-between gap-3`}>
        <span><span className="block text-sm font-semibold text-foreground">Let calls ring in quiet hours</span><span className="block text-xs text-muted-foreground">Quiet hours are set in Time management. They silence phone pushes even when the app is closed.</span></span>
        <Switch checked={prefs.calls_in_quiet} onCheckedChange={(v) => void change({ calls_in_quiet: v })} aria-label="Let calls ring in quiet hours" />
      </div>
    </div>
  );
};

export default NotificationPrefsPanel;
