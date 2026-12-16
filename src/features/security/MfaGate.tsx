import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { cleanCode, isRecoveryCode, needsSecondStep, normalizeRecoveryCode, redeemRecoveryCode, verifyAuthenticatorCode } from "./mfa";

const field = "w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-3 text-center text-lg tracking-widest text-white outline-none focus:border-white/40";

/** After signing in, an account with two-step login must enter its authenticator code before the app opens. */
const MfaGate = () => {
  const { user, signOut } = useAuth() as { user: { id: string } | null; signOut?: () => Promise<void> };
  const [needs, setNeeds] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => { try { setNeeds(await needsSecondStep()); } catch { setNeeds(false); } }, []);
  useEffect(() => { if (!user) { setNeeds(false); return; } void check(); }, [user, check]);

  if (!user || !needs) return null;

  const submit = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      if (recovery) {
        const code = normalizeRecoveryCode(value);
        if (!isRecoveryCode(code)) { setError("Enter the 10-character code, like abcde-12345"); return; }
        if (!(await redeemRecoveryCode(code))) { setError("That recovery code isn't right, or it was already used"); return; }
      } else {
        await verifyAuthenticatorCode(cleanCode(value));
      }
      setValue(""); await check();
    } catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(false); }
  };

  const ready = recovery ? isRecoveryCode(normalizeRecoveryCode(value)) : cleanCode(value).length === 6;
  return (
    <div role="dialog" aria-modal="true" aria-label="Two-step login" className="fixed inset-0 z-[310] flex flex-col items-center justify-center gap-4 bg-[#07070a] p-8 text-center text-white">
      <ShieldCheck className="h-10 w-10 text-emerald-300" />
      <p className="text-xl font-bold">{recovery ? "Use a recovery code" : "Enter your 6-digit code"}</p>
      <p className="max-w-xs text-sm text-white/65">{recovery ? "Using a code switches two-step login off, so you can turn it back on in Settings." : "Open your authenticator app and type the code for Primegram X."}</p>
      <form className="w-full max-w-xs space-y-3" onSubmit={e => { e.preventDefault(); void submit(); }}>
        <input autoFocus aria-label={recovery ? "Recovery code" : "Authenticator code"} inputMode={recovery ? "text" : "numeric"} autoComplete="one-time-code" value={value}
          onChange={e => setValue(recovery ? normalizeRecoveryCode(e.target.value) : cleanCode(e.target.value))} placeholder={recovery ? "abcde-12345" : "123456"} className={field} />
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        <button type="submit" disabled={busy || !ready} className="w-full rounded-xl bg-white px-4 py-3 text-sm font-bold text-black disabled:opacity-50">{busy ? "Checking…" : "Continue"}</button>
      </form>
      <button onClick={() => { setRecovery(r => !r); setValue(""); setError(null); }} className="text-xs text-white/60 underline underline-offset-4">{recovery ? "Use my authenticator app" : "I lost my authenticator app"}</button>
      <button onClick={() => void (signOut ? signOut() : undefined)} className="text-xs text-white/40">Sign out</button>
    </div>
  );
};

export default MfaGate;
