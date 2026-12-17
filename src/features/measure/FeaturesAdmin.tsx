import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { groupUsage } from "./events";
import { enoughToCompare, flagError, loadEffect, loadFlags, loadUsage, pct, rate, removeFlag, saveFlag, type Effect, type Flag, type Usage } from "./flags";

const DAYS = [7, 30, 90];

/** Admin tab (full admins): how much new features are used, feature flags, and whether a flag changes behaviour. */
const FeaturesAdmin = ({ glass }: { glass: string }) => {
  const [days, setDays] = useState(30);
  const [usage, setUsage] = useState<Usage[] | null>(null);
  const [flags, setFlags] = useState<Flag[] | null>(null);
  const [draft, setDraft] = useState<Record<string, number>>({});
  const [newKey, setNewKey] = useState("");
  const [cmp, setCmp] = useState<{ flag: string; event: string }>({ flag: "", event: "" });
  const [effect, setEffect] = useState<Effect | null>(null);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try { setFlags(await loadFlags()); } catch (e) { toast.error(flagError(e)); setFlags([]); }
  }, []);
  useEffect(() => { void loadAll(); }, [loadAll]);
  useEffect(() => {
    setUsage(null);
    let dead = false;
    void loadUsage(days).then(u => { if (!dead) setUsage(u); }).catch(e => { if (!dead) { toast.error(flagError(e)); setUsage([]); } });
    return () => { dead = true; };
  }, [days]);

  const groups = useMemo(() => groupUsage(usage ?? []), [usage]);

  const update = async (f: Flag, enabled: boolean, rollout: number) => {
    setBusy(true);
    try { await saveFlag(f.key, enabled, rollout); await loadAll(); toast.success("Saved"); }
    catch (e) { toast.error(flagError(e)); }
    finally { setBusy(false); }
  };
  const add = async () => {
    const key = newKey.trim().toLowerCase();
    setBusy(true);
    try { await saveFlag(key, false, 100, "New flag"); setNewKey(""); await loadAll(); }
    catch (e) { toast.error(flagError(e)); }
    finally { setBusy(false); }
  };
  const compare = async () => {
    if (!cmp.flag || !cmp.event) { toast.error("Pick a flag and an event"); return; }
    setBusy(true);
    try { setEffect(await loadEffect(cmp.flag, cmp.event, days)); }
    catch (e) { toast.error(flagError(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-4">
      <div className="flex gap-2" role="group" aria-label="Time range">
        {DAYS.map(d => <button key={d} onClick={() => setDays(d)} aria-pressed={days === d} className={`rounded-full px-3 py-1 text-xs font-semibold ${days === d ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>{d} days</button>)}
      </div>

      <div className={`space-y-3 rounded-2xl p-3 ${glass}`}>
        <p className="text-sm font-semibold">Feature use</p>
        <p className="text-xs text-muted-foreground">Counts from the app's own event log. Teen accounts are never logged. "People" are signed-in accounts.</p>
        {usage === null ? <p className="text-sm text-muted-foreground">Loading…</p> : groups.map(g => (
          <div key={g.group}>
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g.group}</p>
            {g.rows.map(r => (
              <div key={r.name} className="flex items-center justify-between gap-2 border-t border-white/10 py-1.5 text-sm first:border-0">
                <span className="min-w-0 flex-1 truncate">{r.label}</span>
                <span className="tabular-nums text-muted-foreground">{r.events} times · {r.users} people</span>
              </div>
            ))}
          </div>
        ))}
      </div>

      <div className={`space-y-3 rounded-2xl p-3 ${glass}`}>
        <p className="text-sm font-semibold">Feature flags</p>
        <p className="text-xs text-muted-foreground">Turn a feature off for everyone, or show it to a share of people. Each person stays in the same group as the share grows.</p>
        {flags === null ? <p className="text-sm text-muted-foreground">Loading…</p> : flags.map(f => {
          const rollout = draft[f.key] ?? f.rollout;
          return (
            <div key={f.key} className="space-y-1 border-t border-white/10 pt-2 first:border-0 first:pt-0">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0"><span className="block text-sm font-semibold">{f.key}</span><span className="block truncate text-xs text-muted-foreground">{f.description}</span></span>
                <button disabled={busy} onClick={() => void update(f, !f.enabled, rollout)} aria-pressed={f.enabled} aria-label={`${f.key} ${f.enabled ? "on" : "off"}`} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${f.enabled ? "bg-emerald-500 text-black" : "bg-secondary"}`}>{f.enabled ? "On" : "Off"}</button>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <input type="range" min={0} max={100} step={5} value={rollout} onChange={e => setDraft(s => ({ ...s, [f.key]: Number(e.target.value) }))} aria-label={`${f.key} rollout`} className="flex-1" />
                <span className="w-10 text-right tabular-nums">{rollout}%</span>
                <button disabled={busy || rollout === f.rollout} onClick={() => void update(f, f.enabled, rollout)} className="rounded-lg bg-secondary px-2 py-1 font-semibold disabled:opacity-40">Save</button>
                <button disabled={busy} onClick={() => { if (window.confirm(`Delete flag ${f.key}? The app then treats it as on.`)) void removeFlag(f.key).then(loadAll).catch(e => toast.error(flagError(e))); }} className="rounded-lg bg-rose-500/70 px-2 py-1 font-semibold text-white">Delete</button>
              </div>
            </div>
          );
        })}
        <div className="flex gap-2 border-t border-white/10 pt-2">
          <input value={newKey} onChange={e => setNewKey(e.target.value)} maxLength={40} placeholder="new_flag_name" aria-label="New flag name" className="flex-1 rounded-lg bg-secondary/50 px-2 py-1.5 text-xs outline-none" />
          <button disabled={busy || newKey.trim().length < 2} onClick={() => void add()} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Add</button>
        </div>
      </div>

      <div className={`space-y-2 rounded-2xl p-3 ${glass}`}>
        <p className="text-sm font-semibold">Does a flag change behaviour?</p>
        <p className="text-xs text-muted-foreground">Of the people active in the last {days} days, how many did the event with the flag on, and with it off.</p>
        <div className="flex gap-2">
          <select value={cmp.flag} onChange={e => setCmp(c => ({ ...c, flag: e.target.value }))} aria-label="Flag" className="flex-1 rounded-lg bg-secondary/50 px-2 py-1.5 text-xs"><option value="">Flag…</option>{(flags ?? []).map(f => <option key={f.key} value={f.key}>{f.key}</option>)}</select>
          <select value={cmp.event} onChange={e => setCmp(c => ({ ...c, event: e.target.value }))} aria-label="Event" className="flex-1 rounded-lg bg-secondary/50 px-2 py-1.5 text-xs"><option value="">Event…</option>{groups.flatMap(g => g.rows).map(r => <option key={r.name} value={r.name}>{r.label}</option>)}</select>
          <button disabled={busy} onClick={() => void compare()} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold">Compare</button>
        </div>
        {effect && (
          <div className="space-y-1 text-sm" data-testid="effect">
            <p>Flag on: <b>{pct(rate(effect.on_did, effect.on_active))}</b> <span className="text-muted-foreground">({effect.on_did} of {effect.on_active})</span></p>
            <p>Flag off: <b>{pct(rate(effect.off_did, effect.off_active))}</b> <span className="text-muted-foreground">({effect.off_did} of {effect.off_active})</span></p>
            {!enoughToCompare(effect) && <p className="text-xs text-amber-400">Too few people on one side to tell yet (needs 30 each).</p>}
          </div>
        )}
      </div>
    </div>
  );
};

export default FeaturesAdmin;
