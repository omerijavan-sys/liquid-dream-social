import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, BadgeCheck, Clock, XCircle } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { CATEGORIES, ID_TYPES, formError, needsBack, myBlock, myRequests, submitRequest, verificationError, type VerificationRequest } from "./verification";

const field = "w-full rounded-xl border border-border/50 bg-secondary/40 px-3 py-2.5 text-sm text-foreground outline-none focus:border-primary/60";

const VerificationRequestPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [block, setBlock] = useState<string | null | undefined>(undefined);
  const [requests, setRequests] = useState<VerificationRequest[]>([]);
  const [category, setCategory] = useState("creator");
  const [fullName, setFullName] = useState("");
  const [links, setLinks] = useState("");
  const [note, setNote] = useState("");
  const [docType, setDocType] = useState("national_id");
  const [file, setFile] = useState<File | null>(null);
  const [back, setBack] = useState<File | null>(null);
  const [selfie, setSelfie] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { const [b, r] = await Promise.all([myBlock(), myRequests()]); setBlock(b); setRequests(r); }
    catch (e) { toast.error(verificationError(e)); setBlock("Couldn't check your account. Try again later."); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const input = { category, fullName, links, note, docType, file, back, selfie };
  const problem = formError(input);
  const last = requests[0];

  const send = async () => {
    if (!user || busy) return;
    setBusy(true);
    try { await submitRequest(user.id, input); toast.success("Request sent. We'll let you know."); setFile(null); setBack(null); setSelfie(null); await load(); }
    catch (e) { toast.error(verificationError(e)); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Get verified</h1>
      </div>
      <div className="mx-auto max-w-md space-y-4 p-4">
        <p className="text-sm text-muted-foreground">The tick shows people your account is the real one. Premium perks work as soon as you subscribe; the tick appears after we check your ID. Only Primegram admins can see your documents, and they&apos;re deleted as soon as we decide.</p>

        {last?.status === "approved" && <div className="flex items-center gap-2 rounded-2xl bg-emerald-500/15 p-3 text-sm text-emerald-200"><BadgeCheck className="h-5 w-5" /> You&apos;re verified.</div>}
        {last?.status === "pending" && <div className="flex items-center gap-2 rounded-2xl bg-amber-500/15 p-3 text-sm text-amber-200"><Clock className="h-5 w-5" /> Your request is being reviewed.</div>}
        {last?.status === "rejected" && <div className="flex items-start gap-2 rounded-2xl bg-rose-500/15 p-3 text-sm text-rose-200"><XCircle className="mt-0.5 h-5 w-5 shrink-0" /><span>Your last request wasn&apos;t approved{last.reason ? `: ${last.reason}` : "."}</span></div>}

        {block === undefined && <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p>}
        {typeof block === "string" && last?.status !== "approved" && last?.status !== "pending" && <p className="rounded-2xl border border-border/40 bg-card/40 p-3 text-sm text-muted-foreground">{block}</p>}

        {block === null && (
          <form className="space-y-3" onSubmit={e => { e.preventDefault(); void send(); }}>
            <label className="block text-xs text-muted-foreground">Category
              <select value={category} onChange={e => setCategory(e.target.value)} className={`${field} mt-1`}>
                {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="block text-xs text-muted-foreground">Full name (as on your ID)
              <input value={fullName} onChange={e => setFullName(e.target.value)} maxLength={100} className={`${field} mt-1`} />
            </label>
            <label className="block text-xs text-muted-foreground">Kind of ID
              <select value={docType} onChange={e => setDocType(e.target.value)} className={`${field} mt-1`}>
                {ID_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="block text-xs text-muted-foreground">{needsBack(docType) ? "Front of your ID" : "Photo or PDF of your ID"} (up to 5 MB)
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-foreground" />
            </label>
            {needsBack(docType) && <label className="block text-xs text-muted-foreground">Back of your ID
              <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => setBack(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-foreground" />
            </label>}
            <label className="block text-xs text-muted-foreground">A photo of you holding the ID
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => setSelfie(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm text-foreground" />
            </label>
            <label className="block text-xs text-muted-foreground">Links that show who you are (one per line, up to 5)
              <textarea value={links} onChange={e => setLinks(e.target.value)} rows={3} placeholder="https://" className={`${field} mt-1`} />
            </label>
            <label className="block text-xs text-muted-foreground">Anything else we should know? (optional)
              <textarea value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={500} className={`${field} mt-1`} />
            </label>
            {problem && fullName.length + links.length + note.length > 0 && <p className="text-xs text-rose-300">{problem}</p>}
            <button type="submit" disabled={busy || !!problem} className="w-full rounded-xl bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Sending…" : "Send request"}</button>
          </form>
        )}
      </div>
    </div>
  );
};

export default VerificationRequestPage;
