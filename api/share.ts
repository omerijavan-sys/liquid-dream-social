import { applyPreview, canonicalPath, cleanPreview, isId, isKind } from "./_preview";

export const config = { runtime: "edge" };

const SB_URL = process.env.VITE_SUPABASE_URL || "https://nrtvvddlnreqskzqksss.supabase.co";
const SB_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || "";

/**
 * Serves the normal app page for a shared post, reel or profile link, with a rich preview (title, text, picture) so
 * the link looks right in WhatsApp, X, Telegram and Facebook. People still land in the app. Anything private, teen,
 * adult or otherwise not public gets the app's normal generic preview (the database decides, see share_preview).
 */
export default async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = `${url.protocol}//${url.host}`;
  const kind = url.searchParams.get("kind");
  const id = url.searchParams.get("id");

  let html: string;
  try {
    const shell = await fetch(`${origin}/index.html`);
    if (!shell.ok) throw new Error("shell");
    html = await shell.text();
  } catch { return Response.redirect(`${origin}/`, 302); }

  const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, s-maxage=300, stale-while-revalidate=3600" };
  if (!isKind(kind) || !isId(id) || !SB_KEY) return new Response(html, { status: 200, headers });

  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/share_preview`, {
      method: "POST", headers: { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ _kind: kind, _id: id }),
    });
    const preview = r.ok ? cleanPreview(await r.json()) : null;
    if (preview) html = applyPreview(html, preview, `${origin}${canonicalPath(kind, id)}`, `${origin}/og-banner.png`);
  } catch { /* generic preview */ }
  return new Response(html, { status: 200, headers });
}
