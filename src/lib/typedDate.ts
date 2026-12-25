/**
 * Helpers for date and time boxes that people can type into as well as pick from a calendar.
 * Dates are typed day first (DD/MM/YYYY); a year-first date (YYYY-MM-DD) is accepted too.
 * Values handed back to forms keep the native formats: "YYYY-MM-DD" and "HH:MM" (24 h).
 */

const pad = (n: number) => String(n).padStart(2, "0");

/** Today as "YYYY-MM-DD" in local time. */
export const todayIso = (now = new Date()) => isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());

export const isoDate = (y: number, m: number, d: number) => `${String(y).padStart(4, "0")}-${pad(m)}-${pad(d)}`;

/** True when y-m-d is a real calendar day (no 31/02, no 29/02 outside leap years). */
export const realDay = (y: number, m: number, d: number): boolean => {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (y < 1 || m < 1 || m > 12 || d < 1) return false;
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};

/** "2000-05-14" → "14/05/2000"; anything else → "". */
export const isoToTyped = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
};

/**
 * Shapes what someone types into DD/MM/YYYY as they go: slashes are added after the day
 * and the month, a separator they type (/, -, ., space) ends a one-digit day or month,
 * and deleting is never undone. A year-first date ("2000-05-14") is left as typed.
 */
export const maskTypedDate = (raw: string, prev = ""): string => {
  if (raw.length < prev.length && prev.startsWith(raw)) return raw;
  const t = raw.replace(/^\s+/, "");
  if (/^\d{4}[-/.\s]/.test(t)) return t.replace(/[^\d-/.\s]/g, "").slice(0, 10);
  const segs = ["", "", ""];
  let i = 0;
  for (const ch of t) {
    if (/\d/.test(ch)) {
      if (i < 2 && segs[i].length === 2) i += 1;
      if (i === 2 && segs[2].length >= 4) break;
      segs[i] += ch;
    } else if (i < 2 && segs[i].length > 0) {
      i += 1;
    }
  }
  // A full two-digit day or month just typed moves on to the next part by itself.
  if (i < 2 && segs[i].length === 2 && /\d$/.test(t)) i += 1;
  return segs.slice(0, i + 1).join("/");
};

export type TypedDate = { iso: string | null; complete: boolean };

/** Reads a typed date. complete is true once the text has a day, a month and a 4-digit year; iso is set only for a real day. */
export const parseTypedDate = (text: string): TypedDate => {
  const t = (text || "").trim();
  let y: number, m: number, d: number;
  const ymd = /^(\d{4})[-/.\s](\d{1,2})[-/.\s](\d{1,2})$/.exec(t);
  const dmy = /^(\d{1,2})[-/.\s](\d{1,2})[-/.\s](\d{4})$/.exec(t);
  if (ymd) [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else return { iso: null, complete: false };
  return { iso: realDay(y, m, d) ? isoDate(y, m, d) : null, complete: true };
};

/** "2000-05-14" → "14 May 2000", for messages. */
export const readableDate = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
};

/** A message for a typed date, or null when it's fine (an empty box is left to the form's own check). */
export const typedDateError = (text: string, opts: { min?: string; max?: string; final?: boolean } = {}): string | null => {
  if (!text.trim()) return null;
  const { iso, complete } = parseTypedDate(text);
  if (!complete) return opts.final ? "Type the date as DD/MM/YYYY, for example 14/05/2000" : null;
  if (!iso) return "That date doesn't exist. Check the day and month";
  if (opts.min && iso < opts.min) return `Use a date on or after ${readableDate(opts.min)}`;
  if (opts.max && iso > opts.max) return `Use a date on or before ${readableDate(opts.max)}`;
  return null;
};

/** Shapes a typed time: adds ":" after a two-digit hour and keeps an am/pm ending. */
export const maskTypedTime = (raw: string, prev = ""): string => {
  if (raw.length < prev.length && prev.startsWith(raw)) return raw;
  const t = raw.toLowerCase().replace(/[^\d:.\sapm]/g, "").replace(/^\s+/, "");
  const suffix = (/[ap]m?$/.exec(t) ?? [""])[0];
  const num = t.slice(0, t.length - suffix.length);
  let h = "", mm = "", seg = 0;
  for (const ch of num) {
    if (/\d/.test(ch)) {
      if (seg === 0 && h.length === 2) seg = 1;
      if (seg === 1 && mm.length === 2) break;
      if (seg === 0) h += ch; else mm += ch;
    } else if ((ch === ":" || ch === ".") && seg === 0 && h) {
      seg = 1;
    }
  }
  if (seg === 0 && h.length === 2 && /\d$/.test(num) && !suffix) seg = 1;
  let out = h;
  if (seg === 1 && (mm || !suffix)) out += ":" + mm;
  if (suffix) out += (out ? " " : "") + suffix;
  return out;
};

/** "14:30", "2:30 pm", "1430" → "14:30"; null if it isn't a time. */
export const parseTypedTime = (text: string): string | null => {
  const t = (text || "").trim().toLowerCase();
  const m = /^(\d{1,2})(?:[:.\s]?(\d{2}))?\s*(am?|pm?)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (m[2] === undefined && !m[3]) return null;
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    if (m[3].startsWith("p") && h !== 12) h += 12;
    if (m[3].startsWith("a") && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${pad(h)}:${pad(min)}`;
};
