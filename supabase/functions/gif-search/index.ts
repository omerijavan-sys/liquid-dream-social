/**
 * GIF search for chats and comments. Uses GIPHY (GIPHY_API_KEY) or, if that isn't set, Tenor (TENOR_API_KEY).
 * POST { q?: string, limit?: number }  ->  { gifs: { id, url, preview, width, height }[] }
 * An empty q returns trending GIFs. Signed-in members only (verify_jwt).
 */
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Gif = { id: string; url: string; preview: string; width: number; height: number };

const giphy = async (key: string, q: string, limit: number): Promise<Gif[]> => {
  const base = q ? "https://api.giphy.com/v1/gifs/search" : "https://api.giphy.com/v1/gifs/trending";
  const u = new URL(base);
  u.searchParams.set("api_key", key);
  u.searchParams.set("limit", String(limit));
  u.searchParams.set("rating", "pg-13");
  if (q) u.searchParams.set("q", q);
  const r = await fetch(u);
  if (!r.ok) throw new Error(`GIPHY ${r.status}`);
  const d = await r.json();
  // deno-lint-ignore no-explicit-any
  return (d.data ?? []).map((g: any) => ({
    id: String(g.id),
    url: g.images?.downsized_medium?.url || g.images?.original?.url,
    preview: g.images?.fixed_width_small?.url || g.images?.fixed_width?.url,
    width: Number(g.images?.fixed_width?.width) || 200,
    height: Number(g.images?.fixed_width?.height) || 200,
  })).filter((g: Gif) => g.url?.startsWith("https://"));
};

const tenor = async (key: string, q: string, limit: number): Promise<Gif[]> => {
  const u = new URL(q ? "https://tenor.googleapis.com/v2/search" : "https://tenor.googleapis.com/v2/featured");
  u.searchParams.set("key", key);
  u.searchParams.set("limit", String(limit));
  u.searchParams.set("contentfilter", "medium");
  u.searchParams.set("media_filter", "gif,tinygif");
  if (q) u.searchParams.set("q", q);
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Tenor ${r.status}`);
  const d = await r.json();
  // deno-lint-ignore no-explicit-any
  return (d.results ?? []).map((g: any) => ({
    id: String(g.id),
    url: g.media_formats?.gif?.url,
    preview: g.media_formats?.tinygif?.url || g.media_formats?.gif?.url,
    width: Number(g.media_formats?.tinygif?.dims?.[0]) || 200,
    height: Number(g.media_formats?.tinygif?.dims?.[1]) || 200,
  })).filter((g: Gif) => g.url?.startsWith("https://"));
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    const q = String(body.q ?? "").trim().slice(0, 60);
    const limit = Math.min(Math.max(Number(body.limit) || 24, 1), 40);
    const giphyKey = Deno.env.get("GIPHY_API_KEY");
    const tenorKey = Deno.env.get("TENOR_API_KEY");
    if (!giphyKey && !tenorKey) return json({ error: "not_configured", gifs: [] }, 503);
    const gifs = giphyKey ? await giphy(giphyKey, q, limit) : await tenor(tenorKey!, q, limit);
    return json({ gifs });
  } catch (e) {
    console.error("gif-search", e);
    return json({ error: "Couldn't load GIFs", gifs: [] }, 502);
  }
});
