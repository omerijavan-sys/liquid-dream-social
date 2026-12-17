import { useEffect, useState } from "react";
import { getDeviceId, myDevices, type Device } from "./mfa";

const card = "rounded-2xl border border-white/10 bg-white/[0.04] p-4";

/** "Where you're signed in": one row per device that has signed in to this account. */
const SignInHistory = () => {
  const [rows, setRows] = useState<Device[] | null>(null);
  const me = getDeviceId();
  useEffect(() => { void myDevices().then(setRows).catch(() => setRows([])); }, []);
  return (
    <div className={card}>
      <p className="mb-1 text-sm font-semibold text-foreground">Where you&apos;ve signed in</p>
      <p className="mb-2 text-xs text-muted-foreground">Don&apos;t recognise one? Sign out of all devices below, then change your password and turn on two-step login.</p>
      {rows === null && <p className="text-xs text-muted-foreground">Loading…</p>}
      {rows && rows.length === 0 && <p className="text-xs text-muted-foreground">Nothing recorded yet.</p>}
      <ul className="divide-y divide-white/10">
        {(rows ?? []).map(d => (
          <li key={d.device_id} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 truncate text-foreground">{d.label}{d.device_id === me && <span className="ml-2 rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] text-emerald-300">This device</span>}</span>
            <span className="shrink-0 text-xs text-muted-foreground">{new Date(d.last_seen).toLocaleDateString()}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};

export default SignInHistory;
