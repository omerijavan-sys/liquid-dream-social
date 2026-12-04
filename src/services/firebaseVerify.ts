import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, sendEmailVerification, linkWithPhoneNumber,
  signInWithPhoneNumber, RecaptchaVerifier, type ConfirmationResult, type User,
} from "firebase/auth";
import { getFirebaseAuth } from "@/lib/firebase";
import { supabase } from "@/integrations/supabase/client";
import { authHeader } from "@/utils/authFetch";

export class VerifyError extends Error {
  code: string;
  /** true when live SMS is unavailable because the Firebase project isn't on the Blaze plan */
  billing: boolean;
  constructor(message: string, code = "unknown", billing = false) { super(message); this.code = code; this.billing = billing; }
}

const MESSAGES: Record<string, string> = {
  "auth/invalid-email": "That email address doesn't look right.",
  "auth/weak-password": "Pick a password with at least 6 characters.",
  "auth/wrong-password": "That email already has a verification login — the password doesn't match.",
  "auth/invalid-credential": "That email already has a verification login — the password doesn't match.",
  "auth/user-not-found": "No verification login for that email yet.",
  "auth/too-many-requests": "Too many tries. Please wait a few minutes and try again.",
  "auth/invalid-phone-number": "That phone number doesn't look right.",
  "auth/invalid-verification-code": "That code isn't right. Check it and try again.",
  "auth/code-expired": "That code has expired. Send a new one.",
  "auth/captcha-check-failed": "Security check failed. Refresh the page and try again.",
  "auth/credential-already-in-use": "That phone number is already linked to another verification login.",
  "auth/provider-already-linked": "A phone number is already linked here. Refresh and check your status.",
  "auth/operation-not-allowed": "Firebase refused this. Phone sign-in must be Enabled, and the country (Kenya +254) must be allowed under Authentication → Settings → SMS region policy.",
  "auth/network-request-failed": "No connection. Check your internet and try again.",
  "auth/quota-exceeded": "The SMS limit has been reached for today. Try again tomorrow.",
  "auth/billing-not-enabled": "Live SMS codes need Firebase's Blaze (pay-as-you-go) plan. You can still verify with a Firebase test phone number.",
};

export const friendlyAuthError = (e: unknown): VerifyError => {
  if (e instanceof VerifyError) return e;
  const code = (e as { code?: string })?.code || "unknown";
  const billing = code === "auth/billing-not-enabled" || /billing[-_ ]not[-_ ]enabled/i.test(String((e as Error)?.message));
  const key = billing ? "auth/billing-not-enabled" : code;
  const base = MESSAGES[key] || (e as Error)?.message || "Something went wrong. Please try again.";
  return new VerifyError(code !== "unknown" && !base.includes(code) ? `${base} (${code})` : base, key, billing);
};

/** Ask our server to check the Firebase token and record the result in Supabase. */
export const syncVerification = async (user: User): Promise<{ emailVerified: boolean; phoneVerified: boolean; phone: string | null }> => {
  const idToken = await user.getIdToken(true); // refresh so the new emailVerified / phone claims are inside
  const { data, error } = await supabase.functions.invoke("firebase-verify-sync", { body: { idToken }, headers: { Authorization: await authHeader() } });
  if (error) {
    let msg = "Could not save your verification.";
    try { const b = await (error as { context?: Response }).context?.json(); if (b?.error) msg = b.error; } catch { /* keep default */ }
    throw new VerifyError(msg, "sync");
  }
  return data;
};

/** Step 1a — create (or sign into) the Firebase login for this email and send the link. */
export const verifyUserEmail = async (email: string, password: string): Promise<{ sent: boolean; alreadyVerified: boolean }> => {
  const auth = getFirebaseAuth();
  try {
    let user: User;
    try {
      user = (await createUserWithEmailAndPassword(auth, email, password)).user;
    } catch (e) {
      if ((e as { code?: string }).code !== "auth/email-already-in-use") throw e;
      user = (await signInWithEmailAndPassword(auth, email, password)).user;
    }
    if (user.emailVerified) { await syncVerification(user); return { sent: false, alreadyVerified: true }; }
    await sendEmailVerification(user);
    return { sent: true, alreadyVerified: false };
  } catch (e) { throw friendlyAuthError(e); }
};

/** Step 1b — "I've clicked the link": reload the Firebase user and, if verified, save it. */
export const checkEmailStatus = async (): Promise<boolean> => {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new VerifyError("Send the verification link first.", "no-user");
  try {
    await user.reload();
    if (!user.emailVerified) return false;
    await syncVerification(user);
    return true;
  } catch (e) { throw friendlyAuthError(e); }
};

/** "+254" + "712 345 678" / "0712345678" -> "+254712345678" */
export const formatPhone = (dial: string, local: string): string => {
  const d = local.replace(/[^\d+]/g, "");
  if (d.startsWith("+")) return d;
  return `${dial}${d.replace(/^0+/, "")}`;
};

let verifier: RecaptchaVerifier | null = null;
let confirmation: ConfirmationResult | null = null;
const resetVerifier = () => { try { verifier?.clear(); } catch { /* ignore */ } verifier = null; };

/** Step 2a — text a 6-digit code. `containerId` is an empty element for the invisible reCAPTCHA. */
export const startPhoneOtp = async (e164: string, containerId: string): Promise<void> => {
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) throw new VerifyError(MESSAGES["auth/invalid-phone-number"], "auth/invalid-phone-number");
  const auth = getFirebaseAuth();
  try {
    resetVerifier();
    verifier = new RecaptchaVerifier(auth, containerId, { size: "invisible" });
    const current = auth.currentUser;
    confirmation = current && !current.phoneNumber
      ? await linkWithPhoneNumber(current, e164, verifier)
      : await signInWithPhoneNumber(auth, e164, verifier);
  } catch (e) { resetVerifier(); throw friendlyAuthError(e); }
};

/** Step 2b — check the 6 digits, then save the verified number (private) and the badge flag. */
export const confirmPhoneOtp = async (code: string): Promise<string> => {
  if (!confirmation) throw new VerifyError("Send a code first.", "no-code");
  try {
    const cred = await confirmation.confirm(code);
    const phone = cred.user.phoneNumber;
    if (!phone) throw new VerifyError("Firebase did not return a phone number.", "no-phone");
    const res = await syncVerification(cred.user);
    confirmation = null; resetVerifier();
    return res.phone || phone;
  } catch (e) { throw friendlyAuthError(e); }
};
