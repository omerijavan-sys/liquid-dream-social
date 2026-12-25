import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { table } from "../shared/ui";
import { appealMessage, decideAppeal, removedThing, type Appeal } from "./appeals";

type Row = Appeal & { username: string | null; removed: string | null };

/** Admin tab: open appeals against bans and removed content. */
const AppealsAdmin = ({ glass }: { glass: string }) => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await table("appeals").select("*").eq("status", "open").order("created_at", { ascending: true }).limit(50);
    if (error) { toast.error(error.message); setRows([]); return; }
    const list = (data ?? []) as Appeal[];
    const { data: ps } = list.length ? await supabase.from("profiles").select("user_id, username").in("user_id", list.map(r => r.user_id)) : { data: [] };
    const names = new Map((ps ?? []).map(p => [p.user_id, p.username]));
    const ids = list.map(r => r.action_id).filter((x): x is string => !!x);
    const { data: acts } = ids.length ? await table("moderation_actions").select("id, reason, source_table").in("id", ids) : { data: [] };
    const why = new Map(((acts ?? []) as { id: string; reason: string; source_table: string }[]).map(a => [a.id, `${removedThing(a.source_table).replace(/^./, c => c.toUpperCase())} removed: ${a.reason}`]));
    setRows(list.map(r => ({ ...r, username: names.get(r.user_id) ?? null, removed: r.action_id ? why.get(r.action_id) ?? null : null })));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const decide = async (r: Row, reverse: boolean) => {
    const reply = (replies[r.id] ?? "").trim();
    if (reply.length < 3) { toast.error("Write a short reply first"); return; }
    setBusy(r.id);
    try {
      const note = await decideAppeal(r.id, reverse, reply);
      toast.success(reverse ? "Reversed" : "Upheld");
      if (note) toast.message(note);
      await load();
    } catch (e) { toast.error(appealMessage(e)); }
    finally { setBusy(null); }
  };

  if (rows === null) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!rows.length) return <p className="text-sm text-muted-foreground">No appeals waiting.</p>;
  return (
    <div className="space-y-3">
      {rows.map(r => (
        <div key={r.id} className={`space-y-2 rounded-2xl p-3 ${glass}`}>
          <p className="text-sm font-semibold">@{r.username ?? "unknown"} <span className="font-normal text-muted-foreground">{r.kind === "ban" ? "appeals a suspension" : r.removed ?? "appeals a removal"}</span></p>
          <p className="rounded-lg bg-secondary/50 p-2 text-xs text-muted-foreground">“{r.message}”</p>
          <input value={replies[r.id] ?? ""} onChange={e => setReplies(s => ({ ...s, [r.id]: e.target.value }))} maxLength={500} placeholder="Reply to the user" aria-label="Reply" className="w-full rounded-lg bg-secondary/50 px-2 py-1.5 text-xs outline-none" />
          <div className="flex gap-2">
            <button disabled={busy === r.id} onClick={() => void decide(r, true)} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">Reverse</button>
            <button disabled={busy === r.id} onClick={() => void decide(r, false)} className="rounded-lg bg-rose-500/80 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Uphold</button>
          </div>
        </div>
      ))}
    </div>
  );
};

export default AppealsAdmin;
