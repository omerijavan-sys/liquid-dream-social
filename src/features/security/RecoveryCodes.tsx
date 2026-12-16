import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { makeRecoveryCodes, recoveryCodesLeft } from "./mfa";

const card = "rounded-2xl border border-white/10 bg-white/[0.04] p-4";

/** Recovery codes for two-step login. New codes are shown once; save them somewhere safe. */
const RecoveryCodes = ({ autoShow = false }: { autoShow?: boolean }) => {
  const [codes, setCodes] = useState<string[] | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const make = async () => {
    setBusy(true);
    try { const c = await makeRecoveryCodes(); setCodes(c); setLeft(c.length); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't make codes"); }
    finally { setBusy(false); }
  };
  useEffect(() => { void recoveryCodesLeft().then(setLeft).catch(() => setLeft(0)); }, []);
  useEffect(() => { if (autoShow) void make(); }, [autoShow]);

  const copy = async () => {
    try { await navigator.clipboard.writeText((codes ?? []).join("\n")); toast.success("Copied"); } catch { toast.error("Couldn't copy. Write them down instead"); }
  };

  return (
    <div className={card}>
      <p className="mb-1 text-sm font-semibold text-foreground">Recovery codes</p>
      {codes ? (
        <>
          <p className="mb-2 text-xs text-amber-200">Save these now. They won&apos;t be shown again. Each works once if you lose your authenticator app.</p>
          <ul className="mb-3 grid grid-cols-2 gap-1 font-mono text-sm text-foreground" data-testid="recovery-codes">{codes.map(c => <li key={c}>{c}</li>)}</ul>
          <Button variant="secondary" onClick={() => void copy()}>Copy codes</Button>
        </>
      ) : (
        <>
          <p className="mb-3 text-xs text-muted-foreground">{left === null ? "…" : left > 0 ? `${left} unused codes left.` : "You have no recovery codes yet."} Making new codes cancels the old ones.</p>
          <Button variant="secondary" disabled={busy} onClick={() => void make()}>{left && left > 0 ? "Make new codes" : "Make recovery codes"}</Button>
        </>
      )}
    </div>
  );
};

export default RecoveryCodes;
