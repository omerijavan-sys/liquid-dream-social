import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/utils/telemetry";
import { rpc } from "../shared/ui";

/** Does this signed-in session still have to enter its authenticator code? */
export const needsSecondStep = async (): Promise<boolean> => {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error || !data) return false; // the server still enforces it, so a failed check here must not lock people out of the app
  return data.nextLevel === "aal2" && data.currentLevel !== "aal2";
};

export const cleanCode = (v: string): string => v.replace(/\D/g, "").slice(0, 6);

export const verifyAuthenticatorCode = async (code: string): Promise<void> => {
  const { data: factors, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  const factor = factors?.totp?.find(f => f.status === "verified");
  if (!factor) throw new Error("No authenticator found on this account");
  const { error: e2 } = await supabase.auth.mfa.challengeAndVerify({ factorId: factor.id, code });
  if (e2) throw new Error("That code isn't right. Check the time on your phone and try again");
};

/** Normalise what someone typed or pasted: "ABCDE 12345" -> "abcde-12345". */
export const normalizeRecoveryCode = (v: string): string => {
  const raw = v.toLowerCase().replace(/[^0-9a-f]/g, "").slice(0, 10);
  return raw.length > 5 ? `${raw.slice(0, 5)}-${raw.slice(5)}` : raw;
};
export const isRecoveryCode = (v: string): boolean => /^[0-9a-f]{5}-[0-9a-f]{5}$/.test(v);

/** Uses a recovery code. True when it worked (two-step login is then switched off on the account). */
export const redeemRecoveryCode = async (code: string): Promise<boolean> => {
  const { data, error } = await rpc<boolean>("use_recovery_code", { _code: code });
  if (error) throw new Error(error.message);
  if (data !== true) return false;
  await supabase.auth.refreshSession();
  return true;
};

export const makeRecoveryCodes = async (): Promise<string[]> => {
  const { data, error } = await rpc<string[]>("generate_recovery_codes");
  if (error || !data) throw new Error(error?.message ?? "Couldn't make recovery codes");
  trackEvent("recovery_codes_made");
  return data;
};

export const recoveryCodesLeft = async (): Promise<number> => {
  const { data } = await rpc<number>("recovery_codes_left");
  return Number(data ?? 0);
};

// ---- sign-in history ----
const DEVICE_KEY = "pg-device-id";
const LAST_KEY = "pg-login-recorded";
const RECORD_EVERY_MS = 6 * 3600_000;

export const getDeviceId = (): string => {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id || id.length < 8) { id = `d-${crypto.randomUUID()}`; localStorage.setItem(DEVICE_KEY, id); }
    return id;
  } catch { return "d-unknown-device"; }
};

/** "Chrome on Android", from the browser's user agent. */
export const describeDevice = (ua: string): string => {
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) ? "iPhone" : /Windows/i.test(ua) ? "Windows" : /Mac OS X|Macintosh/i.test(ua) ? "Mac" : /CrOS/i.test(ua) ? "ChromeOS" : /Linux/i.test(ua) ? "Linux" : "a device";
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const app = /\bwv\b|Capacitor/i.test(ua) ? "the app" : browser;
  return `${app} on ${os}`;
};

export const shouldRecord = (last: number | null, now = Date.now()): boolean => last === null || !Number.isFinite(last) || now - last > RECORD_EVERY_MS || now < last;

export const recordLoginIfDue = async (): Promise<void> => {
  let last: number | null = null;
  try { const v = localStorage.getItem(LAST_KEY); last = v ? Number(v) : null; } catch { /* private mode */ }
  if (!shouldRecord(last)) return;
  const { error } = await rpc("record_login", { _device: getDeviceId(), _label: describeDevice(navigator.userAgent) });
  if (!error) { try { localStorage.setItem(LAST_KEY, String(Date.now())); } catch { /* ignore */ } }
};

export type Device = { device_id: string; label: string; first_seen: string; last_seen: string };
export const myDevices = async (): Promise<Device[]> => {
  const { data, error } = await rpc<Device[]>("my_devices");
  if (error) throw new Error(error.message);
  return data ?? [];
};
