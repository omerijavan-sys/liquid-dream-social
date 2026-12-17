/** Contact matching: numbers and emails are cleaned up and hashed on the device. Only hashes are ever sent. */

const E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** A phone number as +<country><number>, or null when it isn't one. Local Kenyan numbers (07…, 01…, 7…) get +254. */
export const normalizePhone = (raw: string, defaultCode = "254"): string | null => {
  const s = String(raw).trim();
  if (!s) return null;
  const digits = s.replace(/\D/g, "");
  if (!digits) return null;
  let out: string;
  if (s.startsWith("+")) out = `+${digits}`;
  else if (digits.startsWith("00")) out = `+${digits.slice(2)}`;
  else if (digits.startsWith("0")) out = `+${defaultCode}${digits.slice(1)}`;
  else if (digits.startsWith(defaultCode) && digits.length >= defaultCode.length + 8) out = `+${digits}`;
  else if (digits.length === 9) out = `+${defaultCode}${digits}`;
  else return null;
  return E164.test(out) ? out : null;
};

export const normalizeEmail = (raw: string): string | null => {
  const s = String(raw).trim().toLowerCase();
  return EMAIL.test(s) && s.length <= 254 ? s : null;
};

/** Phone numbers and emails found in pasted text (split on lines, commas, semicolons and spaces). Duplicates removed. */
export const parseContacts = (text: string): string[] => {
  const out = new Set<string>();
  for (const token of text.split(/[\n,;]+/)) {
    const t = token.trim();
    if (!t) continue;
    const v = t.includes("@") ? normalizeEmail(t) : normalizePhone(t);
    if (v) out.add(v);
  }
  return [...out];
};

export const sha256Hex = async (text: string): Promise<string> => {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
};

export const MAX_PER_SEARCH = 500;
export const hashContacts = async (items: string[]): Promise<string[]> => Promise.all([...new Set(items)].slice(0, MAX_PER_SEARCH).map(sha256Hex));

/** The phone's own contact picker (Chrome on Android), when it has one. */
type PickerContact = { tel?: string[]; email?: string[] };
type ContactsApi = { select: (props: string[], opts?: { multiple?: boolean }) => Promise<PickerContact[]> };
export const contactPicker = (): ContactsApi | null => {
  const c = (navigator as unknown as { contacts?: ContactsApi }).contacts;
  return c && typeof c.select === "function" ? c : null;
};
export const fromPicker = (rows: PickerContact[]): string[] => {
  const out = new Set<string>();
  for (const r of rows) {
    for (const t of r.tel ?? []) { const v = normalizePhone(t); if (v) out.add(v); }
    for (const e of r.email ?? []) { const v = normalizeEmail(e); if (v) out.add(v); }
  }
  return [...out];
};
