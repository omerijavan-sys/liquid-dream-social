const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

let cached: { token: string; exp: number } | null = null;
async function token(): Promise<string> {
  if (cached && Date.now() < cached.exp) return cached.token;
  const id = (Deno.env.get("SPOTIFY_CLIENT_ID") ?? "").trim(), secret = (Deno.env.get("SPOTIFY_CLIENT_SECRET") ?? "").trim();
  if (!id || !secret) throw Object.assign(new Error("Spotify is not configured"), { status: 503 });
  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) throw Object.assign(new Error(`Spotify auth failed (${r.status})`), { status: 502 });
  const d = await r.json();
  cached = { token: d.access_token, exp: Date.now() + (d.expires_in - 60) * 1000 };
  return cached.token;
}

// Spotify caps search at 10 results per request, so we page (offset) to fill larger requests.
async function search(kind: string, term: string, want: number, bearer: string) {
  const out: any[] = [];
  for (let offset = 0; out.length < want && offset < 30; offset += 10) {
    const url = new URL("https://api.spotify.com/v1/search");
    url.searchParams.set("q", term);
    url.searchParams.set("type", kind);
    url.searchParams.set("limit", "10");
    url.searchParams.set("offset", String(offset));
    const r = await fetch(url, { headers: { Authorization: `Bearer ${bearer}` } });
    if (!r.ok) {
      if (out.length) break;
      // Spotify says why (for example that the app owner's Premium is needed); keep it in the logs.
      const why = await r.text().then(t => { try { return JSON.parse(t)?.error?.message ?? t; } catch { return t; } }).catch(() => "");
      console.error(`spotify search ${r.status}: ${String(why).slice(0, 200)}`);
      throw Object.assign(new Error(`Spotify search failed (${r.status})`), { status: 502 });
    }
    const d = await r.json();
    const items = (d[`${kind}s`]?.items ?? []).filter(Boolean);
    out.push(...items);
    if (items.length < 10) break;
  }
  return out.slice(0, want);
}

// ---- Deezer catalogue (the same one PIXEL's Music Hub uses): titles, artists and covers. ----
// The app then plays each song the usual way: a full Audius version if one exists, else YouTube's player.
// deno-lint-ignore no-explicit-any
async function deezer(term: string | null, want: number): Promise<any[]> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 8000);
  try {
    const path = term ? `/search?q=${encodeURIComponent(term)}&limit=${Math.min(50, want)}` : `/chart/0/tracks?limit=${Math.min(50, want)}`;
    const r = await fetch(`https://api.deezer.com${path}`, { signal: ctrl.signal });
    if (!r.ok) throw new Error(`Deezer ${r.status}`);
    const d = await r.json();
    if (d?.error) throw new Error(`Deezer ${d.error.code ?? ""}`);
    // deno-lint-ignore no-explicit-any
    return ((d?.data ?? []) as any[])
      .filter(x => x?.type === "track" && x.id && x.title && x.readable !== false)
      .slice(0, want)
      .map(x => ({
        id: `dz_${x.id}`, title: String(x.title_short || x.title), artist: String(x.artist?.name ?? ""),
        artwork: x.album?.cover_big ?? x.album?.cover_medium ?? null, duration: Number(x.duration) || null,
        previewUrl: null, source: "deezer", kind: "track",
      }));
  } finally { clearTimeout(t); }
}

// ---- Audius fallback: when Spotify refuses, songs still load (and play in full, also with the app closed) ----
// Audius' Open Music License lets music apps stream these with the artist named and a link back to Audius.
// deno-lint-ignore no-explicit-any
async function audius(term: string | null, want: number): Promise<any[]> {
  const base = "https://api.audius.co/v1/tracks/";
  const params = new URLSearchParams({ app_name: "Primegram", limit: String(Math.min(50, want)) });
  if (term) params.set("query", term); else params.set("time", "week");
  const r = await fetch(`${base}${term ? "search" : "trending"}?${params}`);
  if (!r.ok) throw new Error(`Audius ${r.status}`);
  // deno-lint-ignore no-explicit-any
  const list = ((await r.json()).data ?? []) as any[];
  return list
    .filter(t => t?.id && t.title && !t.is_delete && t.is_streamable !== false && !t.is_stream_gated && t.access?.stream !== false)
    .slice(0, want)
    .map(t => {
      const url = `https://api.audius.co/v1/tracks/${encodeURIComponent(t.id)}/stream?app_name=Primegram`;
      return {
        id: `au_${t.id}`, title: String(t.title).trim(), artist: String(t.user?.name || t.user?.handle || "Audius artist").trim(),
        artwork: t.artwork?.["480x480"] ?? t.artwork?.["150x150"] ?? null, duration: typeof t.duration === "number" ? t.duration : null,
        previewUrl: url, url, link: t.permalink ? `https://audius.co${t.permalink}` : "https://audius.co", source: "audius", kind: "track",
      };
    });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const { q, limit, type } = await req.json().catch(() => ({}));
    const kind = type === "playlist" ? "playlist" : type === "album" ? "album" : "track";
    const term = typeof q === "string" && q.trim().length >= 2 ? q.trim().slice(0, 100) : kind === "track" ? "year:2026" : "top hits";
    const want = Math.min(30, Math.max(1, Number(limit) || 20));
    let raw;
    try { raw = await search(kind, term, want, await token()); }
    catch (e) {
      if (kind !== "track") throw e;
      // Spotify is down or refusing: use Deezer's catalogue like PIXEL does, then Audius, instead of an error.
      const typed = typeof q === "string" && q.trim().length >= 2 ? q.trim().slice(0, 100) : null;
      const dz = await deezer(typed, want).catch(err => { console.error("deezer:", String(err)); return []; });
      if (dz.length) return json({ tracks: dz, items: dz, fallback: "deezer" });
      const tracks = await audius(typed, want).catch(() => { throw e; });
      return json({ tracks, items: tracks, fallback: "audius" });
    }
    if (kind === "playlist") {
      const items = raw.map((p: any) => ({ id: p.id, title: p.name, artist: p.owner?.display_name ?? "Spotify", artwork: p.images?.[0]?.url ?? null, kind: "playlist" }));
      return json({ items });
    }
    if (kind === "album") {
      const items = raw.map((a: any) => ({ id: a.id, title: a.name, artist: (a.artists ?? []).map((x: any) => x.name).join(", "), artwork: a.images?.[0]?.url ?? null, kind: "album" }));
      return json({ items });
    }
    const tracks = raw.map((t: any) => ({
      id: t.id,
      title: t.name,
      artist: (t.artists ?? []).map((a: any) => a.name).join(", "),
      artwork: t.album?.images?.[0]?.url ?? null,
      duration: Math.round((t.duration_ms ?? 0) / 1000) || null,
      previewUrl: t.preview_url ?? null,
      kind: "track",
    }));
    return json({ tracks, items: tracks });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Spotify error" }, (e as { status?: number }).status ?? 500);
  }
});
