import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Loader2, Mail, Phone, ShieldCheck, TriangleAlert, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { firebaseConfigured } from "@/lib/firebase";
import { verifyUserEmail, checkEmailStatus, startPhoneOtp, confirmPhoneOtp, formatPhone, friendlyAuthError } from "@/services/firebaseVerify";

const COUNTRIES = [
  { dial: "+254", label: "🇰🇪 +254" }, { dial: "+255", label: "🇹🇿 +255" }, { dial: "+256", label: "🇺🇬 +256" },
  { dial: "+250", label: "🇷🇼 +250" }, { dial: "+251", label: "🇪🇹 +251" }, { dial: "+234", label: "🇳🇬 +234" },
  { dial: "+27", label: "🇿🇦 +27" }, { dial: "+233", label: "🇬🇭 +233" }, { dial: "+1", label: "🇺🇸 +1" },
  { dial: "+44", label: "🇬🇧 +44" }, { dial: "+91", label: "🇮🇳 +91" }, { dial: "+971", label: "🇦🇪 +971" },
];

const glass = "rounded-2xl border border-white/10 bg-white/[0.04] backdrop-blur-xl";
const input = "w-full rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2.5 text-sm text-white placeholder:text-white/35 outline-none focus:border-white/30";
const btn = "inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-xs font-semibold text-white backdrop-blur transition hover:bg-white/15 disabled:opacity-50";

const VerificationCenter = () => {
  const { user } = useAuth();
  const [emailOk, setEmailOk] = useState(false);
  const [phoneOk, setPhoneOk] = useState(false);
  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [linkSent, setLinkSent] = useState(false);
  const [dial, setDial] = useState("+254");
  const [local, setLocal] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [digits, setDigits] = useState<string[]>(Array(6).fill(""));
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [billing, setBilling] = useState(false);
  const boxes = useRef<(HTMLInputElement | null)[]>([]);

  const load = useCallback(async () => {
    if (!user) return;
    const { data } = await supabase.from("profiles").select("email_verified, phone_verified").eq("user_id", user.id).maybeSingle();
    setEmailOk(!!data?.email_verified); setPhoneOk(!!data?.phone_verified);
  }, [user]);
  useEffect(() => { load(); }, [load]);

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key); setNotice(null);
    try { await fn(); } catch (e) {
      const err = friendlyAuthError(e);
      if (err.billing) setBilling(true); else setNotice(err.message);
    } finally { setBusy(null); }
  };

  const sendLink = () => run("link", async () => {
    const r = await verifyUserEmail(email.trim(), password);
    if (r.alreadyVerified) { setEmailOk(true); toast.success("Email verified"); return; }
    setLinkSent(true); toast.success("Verification link sent — check your inbox (and spam).");
  });
  const refresh = () => run("refresh", async () => {
    if (await checkEmailStatus()) { setEmailOk(true); toast.success("Email verified"); }
    else setNotice("Not verified yet. Open the link in your email, then tap this again.");
  });
  const sendOtp = () => run("otp", async () => {
    await startPhoneOtp(formatPhone(dial, local), "pg-recaptcha");
    setOtpSent(true); setDigits(Array(6).fill("")); setTimeout(() => boxes.current[0]?.focus(), 50);
  });
  const confirm = (code: string) => run("confirm", async () => {
    await confirmPhoneOtp(code); setPhoneOk(true); toast.success("Phone verified");
  });

  const setDigit = (i: number, v: string) => {
    const d = v.replace(/\D/g, "");
    if (d.length > 1) { // paste of the whole code
      const next = d.slice(0, 6).split(""); while (next.length < 6) next.push("");
      setDigits(next); boxes.current[Math.min(d.length, 5)]?.focus();
      if (d.length >= 6) confirm(d.slice(0, 6));
      return;
    }
    const next = [...digits]; next[i] = d; setDigits(next);
    if (d && i < 5) boxes.current[i + 1]?.focus();
    if (next.every(Boolean)) confirm(next.join(""));
  };
  const onKey = (i: number, e: React.KeyboardEvent) => { if (e.key === "Backspace" && !digits[i] && i > 0) boxes.current[i - 1]?.focus(); };

  if (!user) return null;
  const done = emailOk && phoneOk;

  return (
    <section className="rounded-3xl border border-white/10 p-4 text-white shadow-[0_8px_40px_rgba(0,0,0,0.5)]" style={{ background: "#050508" }}>
      <div className="mb-3 flex items-center gap-2">
        <ShieldCheck className="h-4 w-4 text-emerald-300" />
        <h2 className="text-sm font-semibold">Account Security &amp; Verification</h2>
        {done && <span className="ml-auto rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">Fully verified</span>}
      </div>

      {!firebaseConfigured && <div className={`${glass} mb-3 p-3 text-xs text-amber-200`}><TriangleAlert className="mr-1 inline h-3.5 w-3.5" />Verification isn't switched on yet. It will appear here as soon as it's connected.</div>}
      {billing && <div className={`${glass} mb-3 border-amber-300/30 p-3 text-xs text-amber-200`}><TriangleAlert className="mr-1 inline h-3.5 w-3.5" />Live SMS codes need Firebase's Blaze (pay-as-you-go) plan, which isn't on for this project. Email verification works as normal, and phone verification still works with a Firebase test number.</div>}
      {notice && <div className={`${glass} mb-3 p-3 text-xs text-rose-200`}>{notice}</div>}

      {/* Step 1 */}
      <div className={`${glass} mb-3 p-3`}>
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold"><Mail className="h-4 w-4 text-sky-300" />Step 1 · Email Verified {emailOk && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}</div>
        {emailOk ? <p className="text-xs text-white/60">Your email is verified.</p> : (
          <div className="space-y-2">
            <input className={input} type="email" inputMode="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
            <input className={input} type="password" autoComplete="new-password" placeholder="Choose a password for this check (6+ characters)" value={password} onChange={e => setPassword(e.target.value)} />
            <div className="flex gap-2">
              <button className={`${btn} flex-1`} disabled={!firebaseConfigured || !email || password.length < 6 || !!busy} onClick={sendLink}>{busy === "link" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}Send Verification Link</button>
              {linkSent && <button className={btn} disabled={!!busy} onClick={refresh}>{busy === "refresh" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}I've Clicked the Link — Check Status</button>}
            </div>
          </div>
        )}
      </div>

      {/* Step 2 */}
      <div className={`${glass} p-3`}>
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold"><Phone className="h-4 w-4 text-pink-300" />Step 2 · Phone Verified {phoneOk && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}</div>
        {phoneOk ? <p className="text-xs text-white/60">Your phone number is verified and kept private.</p> : (
          <div className="space-y-2">
            <div className="flex gap-2">
              <select className={`${input} !w-28 shrink-0`} value={dial} onChange={e => setDial(e.target.value)} aria-label="Country code">
                {COUNTRIES.map(c => <option key={c.dial} value={c.dial} className="bg-[#050508]">{c.label}</option>)}
              </select>
              <input className={input} type="tel" inputMode="tel" autoComplete="tel-national" placeholder="712 345 678" value={local} onChange={e => setLocal(e.target.value)} />
            </div>
            <button className={`${btn} w-full`} disabled={!firebaseConfigured || local.replace(/\D/g, "").length < 6 || !!busy} onClick={sendOtp}>{busy === "otp" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Phone className="h-3.5 w-3.5" />}{otpSent ? "Resend 6-Digit OTP" : "Send 6-Digit OTP"}</button>
            {otpSent && (
              <div className="flex justify-between gap-1.5 pt-1">
                {digits.map((d, i) => (
                  <input key={i} ref={el => (boxes.current[i] = el)} value={d} onChange={e => setDigit(i, e.target.value)} onKeyDown={e => onKey(i, e)}
                    inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={6} aria-label={`Digit ${i + 1}`}
                    className="h-12 w-full min-w-0 rounded-xl border border-white/15 bg-white/[0.06] text-center text-lg font-bold text-white outline-none focus:border-sky-300/60" />
                ))}
              </div>
            )}
            {busy === "confirm" && <p className="flex items-center gap-1 text-xs text-white/60"><Loader2 className="h-3 w-3 animate-spin" />Checking code…</p>}
          </div>
        )}
        <div id="pg-recaptcha" />
      </div>
    </section>
  );
};
export default VerificationCenter;
