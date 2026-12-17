/** Pure helpers for the link-preview page (api/share). Kept apart so they can be tested. */

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (s: string | null): s is string => !!s && UUID.test(s);
export const KINDS = ["post", "reel", "profile"] as const;
export type Kind = (typeof KINDS)[number];
export const isKind = (s: string | null): s is Kind => !!s && (KINDS as readonly string[]).includes(s);

export type Preview = { kind: Kind; title: string; description: string; image: string | null };

/** The page the preview points to: the same address people were given. */
export const canonicalPath = (kind: Kind, id: string): string =>
  kind === "post" ? `/?post=${id}` : kind === "reel" ? `/reels?r=${id}` : `/profile/${id}`;

/** Only plain https pictures go in a preview. */
const safeImage = (u: unknown): string | null => (typeof u === "string" && /^https:\/\/[^\s"<>]{4,500}$/.test(u) ? u : null);

/** Whatever the database returned, cleaned up. null means "use the generic preview". */
export const cleanPreview = (raw: unknown): Preview | null => {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (!isKind(typeof r.kind === "string" ? r.kind : null)) return null;
  const title = typeof r.title === "string" ? r.title.trim().slice(0, 120) : "";
  if (!title) return null;
  const description = (typeof r.description === "string" ? r.description : "").replace(/\s+/g, " ").trim().slice(0, 200);
  return { kind: r.kind as Kind, title, description: description || "Open on Primegram X.", image: safeImage(r.image) };
};

/** Swaps the preview tags in the app's normal index.html. */
export const applyPreview = (html: string, p: Preview, url: string, fallbackImage: string): string => {
  const image = p.image ?? fallbackImage;
  const swap = (re: RegExp, v: string) => { html = html.replace(re, () => v); };
  const meta = (attr: string, name: string, value: string) => swap(new RegExp(`(<meta ${attr}="${name}" content=")[^"]*(")`, "i"), `<meta ${attr}="${name}" content="${esc(value)}"`);
  swap(/<title>[\s\S]*?<\/title>/i, `<title>${esc(p.title)}</title>`);
  meta("name", "description", p.description);
  meta("property", "og:title", p.title);
  meta("property", "og:description", p.description);
  meta("property", "og:url", url);
  meta("property", "og:image", image);
  meta("property", "og:image:alt", p.title);
  meta("name", "twitter:title", p.title);
  meta("name", "twitter:description", p.description);
  meta("name", "twitter:image", image);
  // the image is usually square or tall, so don't claim the banner size
  swap(/\s*<meta property="og:image:width"[^>]*>/i, "");
  swap(/\s*<meta property="og:image:height"[^>]*>/i, "");
  return html;
};
