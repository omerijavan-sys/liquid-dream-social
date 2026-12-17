import { trackEvent } from "@/utils/telemetry";
import { useEffect } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { readTimePrefs } from "@/features/settings/timeManagement";
import { table } from "../shared/ui";
import { quietPayload, quietSignature } from "./prefs";

const KEY = "primegram-quiet-synced";

/**
 * Quiet hours live on the device (so the app can hush its own pop-ups), but phone pushes come from the server.
 * This copies the quiet hours that apply to this account (including a parent's limits on a teen) to the server
 * whenever they change. It writes nothing for people who never turned quiet hours on.
 */
const QuietHoursSync = () => {
  const { user } = useAuth();
  useEffect(() => {
    if (!user) return;
    let busy = false;
    const run = async () => {
      if (busy) return;
      const p = readTimePrefs();
      const q = { on: p.quietOn, from: p.quietFrom, to: p.quietTo };
      const sig = quietSignature(user.id, q);
      let last: string | null = null;
      try { last = localStorage.getItem(KEY); } catch { /* storage blocked */ }
      if (last === sig) return;
      if (last === null && !q.on) return; // never used: nothing to tell the server
      busy = true;
      try {
        const { error } = await table("notification_prefs").upsert({ user_id: user.id, ...quietPayload(q), updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        if (!error) { try { localStorage.setItem(KEY, sig); } catch { /* ignore */ } if (q.on) trackEvent("quiet_hours_on"); }
      } finally { busy = false; }
    };
    void run();
    const events = ["prime:time-prefs", "primegram:preferences", "focus"];
    events.forEach(e => window.addEventListener(e, run));
    const timer = setInterval(run, 60_000);
    return () => { events.forEach(e => window.removeEventListener(e, run)); clearInterval(timer); };
  }, [user]);
  return null;
};

export default QuietHoursSync;
