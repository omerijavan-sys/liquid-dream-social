import { applyPreview, canonicalPath, cleanPreview, isId, isKind } from "../../api/_preview";

const SB_URL = Netlify.env.get("VITE_SUPABASE_URL") || "https://nrtvvddlnreqskzqksss.supabase.co";
const SB_KEY = Netlify.env.get("VITE_SUPABASE_PUBLISHABLE_KEY") || Netlify.env.get("VITE_SUPABASE_ANON_KEY") || "";

/** Netlify twin of api/share.ts: /post/:id served as the normal app page with link-preview tags (crawlers don't run JS). */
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
