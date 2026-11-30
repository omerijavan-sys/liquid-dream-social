/** Addresses and link formats shared with the other Aurora apps. */
export const STUDIO_STORE = "https://aurora-empire.vercel.app/store.html#studio";
export const CRUSH_SITE = "https://aurora-crush.netlify.app";

/** The longest caption another app or a link may hand us. */
const SHARED_TEXT_MAX = 1000;

export const cleanHandle = (value: string) => value.replace(/\s+/g, "").replace(/[^A-Za-z0-9_]/g, "").slice(0, 20);
export const isHandle = (value: string) => /^[A-Za-z0-9_]{3,20}$/.test(value);
export const crushLink = (handle: string) => `${CRUSH_SITE}/c/${handle}`;

/** An Aurora Crush link standing on its own inside a caption. Look-alike addresses do not match. */
const CRUSH_IN_TEXT = /(^|\s)(?:https:\/\/)?aurora-crush\.netlify\.app\/c\/([A-Za-z0-9_]{3,20})\/?(?=$|\s)/;

export function findCrushLink(caption: string): { handle: string; url: string; rest: string } | null {
  const match = CRUSH_IN_TEXT.exec(caption);
  if (!match) return null;
  const rest = (caption.slice(0, match.index) + match[1] + caption.slice(match.index + match[0].length)).trim();
  return { handle: match[2], url: crushLink(match[2]), rest };
}

/** Joins the title, text and link that another app shared into one caption. */
export function sharedCaption(parts: { title?: string | null; text?: string | null; url?: string | null }): string {
  const text = parts.text?.trim() ?? "";
  const url = parts.url?.trim() ?? "";
  const lines = [text || parts.title?.trim() || ""];
  if (/^https?:\/\//i.test(url) && !text.includes(url)) lines.push(url);
  return lines.filter(Boolean).join("\n").slice(0, SHARED_TEXT_MAX);
}

/** `/create?text=…&url=…`: how a web page opens a new post with the words already written. */
export function captionFromQuery(search: string): string {
  const q = new URLSearchParams(search);
  return sharedCaption({ title: q.get("title"), text: q.get("text"), url: q.get("url") ?? q.get("link") });
}
