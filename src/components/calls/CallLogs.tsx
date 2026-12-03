import { useCallback, useEffect, useState } from "react";
import { PhoneIncoming, PhoneOutgoing, Trash2, ChevronDown } from "lucide-react";
import { deleteLog, listLogs, type CallLog } from "@/services/callAssistant";

/** Every call Aurora placed or answered, with her summary and the full transcript. */
const CallLogs = ({ refreshKey }: { refreshKey: number }) => {
  const [logs, setLogs] = useState<CallLog[] | null>(null); const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => { void listLogs().then(setLogs); }, []);
  useEffect(() => { load(); }, [load, refreshKey]);
  if (!logs) return <p className="text-xs text-muted-foreground">Loading…</p>;
  if (!logs.length) return <p className="rounded-xl bg-white/5 p-3 text-xs text-muted-foreground">No calls yet. Summaries and transcripts will show up here.</p>;
  return (
    <ul className="space-y-2">
      {logs.map((l) => (
        <li key={l.id} className="rounded-xl bg-white/5">
          <button onClick={() => setOpen(open === l.id ? null : l.id)} className="flex w-full items-center gap-2 px-3 py-2.5 text-left" aria-expanded={open === l.id}>
            {l.direction === "inbound" ? <PhoneIncoming className="h-4 w-4 shrink-0 text-sky-300" /> : <PhoneOutgoing className="h-4 w-4 shrink-0 text-violet-300" />}
            <span className="min-w-0 flex-1 text-xs text-foreground"><b>{l.contact_name || l.contact_number || "Unknown caller"}</b>
              <span className="block truncate text-[11px] text-muted-foreground">{l.objective} · {new Date(l.started_at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · {l.mode === "carrier" ? "phone" : "in-app"}{l.status !== "ended" ? ` · ${l.status}` : ""}</span></span>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition ${open === l.id ? "rotate-180" : ""}`} />
          </button>
          {open === l.id && (
            <div className="space-y-2 border-t border-white/10 px-3 py-2.5">
              <p className="whitespace-pre-line text-xs text-foreground/90">{l.summary || "Summary will appear when the call ends."}</p>
              {l.transcript?.length > 0 && <details className="text-[11px] text-muted-foreground"><summary className="cursor-pointer">Transcript</summary>
                <div className="mt-1 space-y-1">{l.transcript.map((t, i) => <p key={i}><b className="text-foreground">{t.who === "aurora" ? "Aurora" : t.who === "you" ? "You" : l.contact_name || "Them"}:</b> {t.text}</p>)}</div></details>}
              <button onClick={() => { void deleteLog(l.id).then(load); }} className="inline-flex items-center gap-1 text-[11px] text-red-300"><Trash2 className="h-3 w-3" />Delete</button>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
};
export default CallLogs;
