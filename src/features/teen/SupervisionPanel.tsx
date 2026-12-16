import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Lock, Copy, ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { BirthDateForm } from "./TeenSync";
import {
  acceptParentInvite, createParentInvite, endSupervision, getAgeStatus, getFollowOverview, listSupervisedTeens, refreshTeenState, saveTeenControls,
  type AgeStatus, type FollowOverviewRow, type SupervisedTeen, type TeenControls,
} from "./teen";

const card = "rounded-2xl border border-border/50 bg-card/60 p-4";
const LIMITS = [0, 30, 60, 90, 120, 180];

const ControlsForm = ({ teen, onChanged }: { teen: SupervisedTeen; onChanged: () => void }) => {
  const [c, setC] = useState<TeenControls>(teen.controls);
  const [busy, setBusy] = useState(false);
  const [overview, setOverview] = useState<FollowOverviewRow[] | null>(null);
  const set = (patch: Partial<TeenControls>) => setC(prev => ({ ...prev, ...patch }));
  const save = async () => {
    setBusy(true);
    try { await saveTeenControls(teen.teen_id, c); toast.success("Saved"); onChanged(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't save"); }
    setBusy(false);
  };
  const stop = async () => {
    if (!window.confirm(`Stop supervising ${teen.name}? Their protections stay on, but you can no longer change them.`)) return;
    try { await endSupervision(teen.teen_id); toast.success("Supervision ended"); onChanged(); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't end supervision"); }
  };
  const show = async () => { try { setOverview(await getFollowOverview(teen.teen_id)); } catch { toast.error("Couldn't load the list"); } };
  return (
    <div className={`${card} space-y-4`} aria-label={`Controls for ${teen.name}`}>
      <p className="text-sm font-semibold text-foreground">{teen.name}</p>
      <div>
        <p className="mb-2 text-xs text-muted-foreground">Daily time limit</p>
        <div className="grid grid-cols-3 gap-2">{LIMITS.map(m => <Button key={m} size="sm" variant={c.daily_limit_minutes === m ? "default" : "secondary"} onClick={() => set({ daily_limit_minutes: m })}>{m === 0 ? "None" : m < 60 ? `${m} min` : `${m / 60} h`}</Button>)}</div>
      </div>
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3"><span className="text-sm text-foreground">Quiet hours</span><Switch checked={c.quiet_on} onCheckedChange={v => set({ quiet_on: v })} aria-label="Quiet hours" /></div>
        {c.quiet_on && (
          <div className="flex gap-2 text-xs text-muted-foreground">
            <label className="flex-1">From<input type="time" value={c.quiet_from} onChange={e => set({ quiet_from: e.target.value })} className="mt-1 w-full rounded-lg bg-secondary/60 px-2 py-1.5 text-sm text-foreground" /></label>
            <label className="flex-1">To<input type="time" value={c.quiet_to} onChange={e => set({ quiet_to: e.target.value })} className="mt-1 w-full rounded-lg bg-secondary/60 px-2 py-1.5 text-sm text-foreground" /></label>
          </div>
        )}
      </div>
      <label className="flex items-center justify-between gap-3 text-sm text-foreground">Who can message them
        <select value={c.dm_policy} onChange={e => set({ dm_policy: e.target.value === "none" ? "none" : "following" })} aria-label="Who can message them" className="rounded-lg bg-secondary/60 px-2 py-1 text-sm">
          <option value="following">People they follow</option><option value="none">No one but you</option>
        </select>
      </label>
      <label className="flex items-center justify-between gap-3 text-sm text-foreground">Sensitive content
        <select value={c.content_level} onChange={e => set({ content_level: e.target.value === "standard" ? "standard" : "less" })} aria-label="Sensitive content" className="rounded-lg bg-secondary/60 px-2 py-1 text-sm">
          <option value="less">Locked at Less</option><option value="standard">They can pick Less or Standard</option>
        </select>
      </label>
      <Button className="w-full" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save changes"}</Button>
      <div className="border-t border-border/50 pt-3">
        <p className="mb-2 text-xs text-muted-foreground">You can see who they follow and have blocked. You can never read their messages.</p>
        {overview ? (
          overview.length === 0 ? <p className="text-xs text-muted-foreground">Nothing to show yet.</p> : (
            <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">{overview.map(r => <li key={`${r.kind}-${r.user_id}`} className="flex justify-between"><span className="text-foreground">@{r.username || r.display_name || "user"}</span><span className="text-xs text-muted-foreground">{r.kind === "blocked" ? "Blocked" : "Following"}</span></li>)}</ul>
          )
        ) : <Button variant="secondary" size="sm" onClick={() => void show()}>See follows and blocks</Button>}
      </div>
      <Button variant="ghost" size="sm" className="text-destructive" onClick={() => void stop()}>Stop supervising</Button>
    </div>
  );
};

const SupervisionPanel = () => {
  const { user } = useAuth();
  const [status, setStatus] = useState<AgeStatus | null>(null);
  const [code, setCode] = useState("");
  const [invite, setInvite] = useState<string | null>(null);
  const [teens, setTeens] = useState<SupervisedTeen[]>([]);
  const [parents, setParents] = useState<string[]>([]);
  const [controls, setControls] = useState<TeenControls | null>(null);
  const [busy, setBusy] = useState(false);

  const userId = user?.id;
  const load = useCallback(async () => {
    if (!userId) return;
    const s = await getAgeStatus();
    setStatus(s);
    if (s?.is_teen) {
      void refreshTeenState(userId);
      const [{ data: links }, { data: c }] = await Promise.all([
        supabase.from("parent_links").select("parent_id").eq("teen_id", userId),
        supabase.from("teen_controls").select("daily_limit_minutes, quiet_on, quiet_from, quiet_to, dm_policy, content_level").eq("teen_id", userId).maybeSingle(),
      ]);
      const ids = (links ?? []).map(l => l.parent_id);
      const { data: ps } = ids.length ? await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids) : { data: [] };
      setParents(ids.map(id => { const p = (ps ?? []).find(x => x.user_id === id); return p?.username || p?.display_name || "Parent"; }));
      setControls(c ? { ...c, quiet_from: c.quiet_from.slice(0, 5), quiet_to: c.quiet_to.slice(0, 5), dm_policy: c.dm_policy === "none" ? "none" : "following", content_level: c.content_level === "standard" ? "standard" : "less" } : null);
    } else if (s?.is_adult) {
      setTeens(await listSupervisedTeens(userId));
    }
  }, [userId]);
  useEffect(() => { void load(); }, [load]);

  if (!user) return <p className="text-sm text-muted-foreground">Sign in to manage supervision.</p>;
  if (!status) return <p className="text-sm text-muted-foreground">Loading…</p>;

  if (!status.has_dob) {
    return <div className={card}><p className="mb-3 text-sm font-semibold text-foreground">Add your date of birth</p><BirthDateForm onSaved={() => void load()} /></div>;
  }

  if (status.is_teen) {
    const invitePrompt = async () => { setBusy(true); try { setInvite(await createParentInvite()); } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't make an invite"); } setBusy(false); };
    return (
      <div className="space-y-3">
        <div className={`${card} flex items-start gap-3`}>
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
          <div className="text-sm text-foreground">Your account has extra protection: it is private, only people you follow can message you, and you see less sensitive content.</div>
        </div>
        {controls && (
          <div className={`${card} space-y-1 text-xs text-muted-foreground`} role="note">
            <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Lock className="h-3.5 w-3.5" />Locked settings</p>
            <p>Daily limit: {controls.daily_limit_minutes > 0 ? `${controls.daily_limit_minutes} min` : "none"}</p>
            <p>Quiet hours: {controls.quiet_on ? `${controls.quiet_from} to ${controls.quiet_to}` : "off"}</p>
            <p>Messages: {controls.dm_policy === "none" ? "only your parent" : "people you follow"}</p>
            <p>Sensitive content: {controls.content_level === "standard" ? "Less or Standard" : "Less"}</p>
            <p className="pt-1">Only a parent can change these.</p>
          </div>
        )}
        <div className={`${card} space-y-3`}>
          <p className="text-sm font-semibold text-foreground">Parents</p>
          {parents.length > 0 ? <p className="text-sm text-foreground">Supervised by {parents.map(p => `@${p}`).join(" and ")}. Only a parent can end supervision.</p> : <p className="text-sm text-muted-foreground">No parent linked yet. Invite one so they can help manage your settings.</p>}
          {parents.length < 2 && <Button variant="secondary" disabled={busy} onClick={() => void invitePrompt()}>Invite a parent</Button>}
          {invite && (
            <div className="rounded-xl bg-secondary/60 p-3 text-center">
              <p className="text-xs text-muted-foreground">Give this code to your parent. They enter it in Settings › Supervision on their own adult account. It works once and expires in 48 hours.</p>
              <p className="mt-2 select-all font-mono text-lg tracking-widest text-foreground" data-testid="invite-code">{invite}</p>
              <Button size="sm" variant="ghost" className="mt-1" onClick={() => void navigator.clipboard?.writeText(invite).then(() => toast.success("Copied"))}><Copy className="mr-1 h-4 w-4" />Copy</Button>
            </div>
          )}
        </div>
      </div>
    );
  }

  const link = async () => {
    setBusy(true);
    try { await acceptParentInvite(code); setCode(""); toast.success("You now supervise this teen"); await load(); } catch (e) { toast.error(e instanceof Error ? e.message : "That code isn't valid"); }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <div className={`${card} space-y-3`}>
        <p className="text-sm font-semibold text-foreground">Supervise a teen</p>
        <p className="text-xs text-muted-foreground">Ask your teen to open Settings › Supervision and tap "Invite a parent". Enter the code they give you.</p>
        <input value={code} onChange={e => setCode(e.target.value.toUpperCase())} maxLength={16} placeholder="Invite code" aria-label="Invite code" className="w-full rounded-xl bg-secondary/60 px-3 py-2 font-mono text-sm tracking-widest text-foreground outline-none" />
        <Button className="w-full" disabled={code.trim().length < 8 || busy} onClick={() => void link()}>Link account</Button>
      </div>
      {teens.map(t => <ControlsForm key={t.teen_id} teen={t} onChanged={() => void load()} />)}
    </div>
  );
};

export default SupervisionPanel;
