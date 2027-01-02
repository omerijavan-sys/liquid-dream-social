import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { table } from "../shared/ui";
import { CATEGORIES, ID_TYPES, reviewRequest, verificationError, type VerificationRequest } from "./verification";

type Row = VerificationRequest & { username: string | null };

/** Admin tab: people waiting for a verified badge. Only full admins can decide (the server checks too). */
const VerificationAdmin = ({ glass }: { glass: string }) => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data, error } = await table("verification_requests").select("*").eq("status", "pending").order("created_at", { ascending: true }).limit(50);
    if (error) { toast.error(error.message); setRows([]); return; }
    const list = (data ?? []) as VerificationRequest[];
    const { data: ps } = list.length ? await supabase.from("profiles").select("user_id, username").in("user_id", list.map(r => r.user_id)) : { data: [] };
    const names = new Map((ps ?? []).map(p => [p.user_id, p.username]));
    setRows(list.map(r => ({ ...r, username: names.get(r.user_id) ?? null })));
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openDoc = async (path: string | null) => {
    if (!path) return;
    const { data, error } = await supabase.storage.from("verification-docs").createSignedUrl(path, 120);
    if (error || !data) { toast.error("Couldn't open the document"); return; }
    window.open(data.signedUrl, "_blank", "noopener,noreferrer");
  };

  const decide = async (r: Row, approve: boolean) => {
    const reason = (reasons[r.id] ?? "").trim();
    if (!approve && reason.length < 3) { toast.error("Write a short reason first"); return; }
    setBusy(r.id);
    try { await reviewRequest(r.id, approve, reason, [r.back_path, r.selfie_path]); toast.success(approve ? "Verified" : "Declined"); await load(); }
    catch (e) { toast.error(verificationError(e)); }
    finally { setBusy(null); }
  };

  if (rows === null) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!rows.length) return <p className="text-sm text-muted-foreground">No verification requests waiting.</p>;
  return (
    <div className="space-y-3">
      {rows.map(r => (
        <div key={r.id} className={`space-y-2 rounded-2xl p-3 ${glass}`}>
          <p className="text-sm font-semibold">{r.full_name} <span className="font-normal text-muted-foreground">@{r.username ?? "unknown"} · {CATEGORIES.find(([v]) => v === r.category)?.[1] ?? r.category}</span></p>
          {r.links.map(l => <a key={l} href={l} target="_blank" rel="noopener noreferrer nofollow" className="block break-all text-xs underline underline-offset-4">{l}</a>)}
          {r.note && <p className="rounded-lg bg-secondary/50 p-2 text-xs text-muted-foreground">“{r.note}”</p>}
          <p className="text-xs text-muted-foreground">{ID_TYPES.find(([v]) => v === r.doc_type)?.[1] ?? "ID"}</p>
          <div className="flex flex-wrap gap-2">
            {([["View ID", r.document_path], ["Back", r.back_path], ["Photo with ID", r.selfie_path]] as const).filter(([, p]) => p).map(([label, p]) => (
              <button key={label} onClick={() => void openDoc(p)} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold">{label}</button>
            ))}
          </div>
          <input value={reasons[r.id] ?? ""} onChange={e => setReasons(s => ({ ...s, [r.id]: e.target.value }))} maxLength={300} placeholder="Reason (needed to decline)" aria-label="Reason" className="w-full rounded-lg bg-secondary/50 px-2 py-1.5 text-xs outline-none" />
          <div className="flex gap-2">
            <button disabled={busy === r.id} onClick={() => void decide(r, true)} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-black disabled:opacity-50">Approve</button>
            <button disabled={busy === r.id} onClick={() => void decide(r, false)} className="rounded-lg bg-rose-500/80 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Decline</button>
          </div>
        </div>
      ))}
    </div>
  );
};

export default VerificationAdmin;
