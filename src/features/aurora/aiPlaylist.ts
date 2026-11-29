import { supabase } from "@/integrations/supabase/client";
import { askAurora } from "@/services/auroraChatAi";

/** Aurora picks ~10 songs for a mood or moment, then each is matched to a playable track. Starts playing the first. */
export async function playAiPlaylist(mood: string): Promise<{ count: number; first?: string }> {
  const raw = await askAurora(
    `Make a playlist of 10 real, well-known songs for: "${mood}". Mix in Kenyan and African artists where they fit. Output only lines in the form Title - Artist, one per line.`,
  );
  const picks = raw.split("\n").map((l) => l.replace(/^[-*\d.)\s"]+|"$/g, "").trim()).filter((l) => l.includes(" - ")).slice(0, 10);
  const found = await Promise.all(picks.map(async (p) => {
    try {
      const { data } = await supabase.functions.invoke("spotify-search", { body: { q: p, limit: 1 } });
      const t = data?.tracks?.[0];
      if (t) return { id: String(t.id), title: String(t.title), artist: String(t.artist), artwork: t.artwork ?? null };
    } catch { /* skip */ }
    const [title, artist] = p.split(" - ");
    return { id: `ai_${title}_${artist}`.replace(/\s+/g, "_").slice(0, 60), title: title.trim(), artist: (artist ?? "").trim(), artwork: null };
  }));
  if (!found.length) return { count: 0 };
  const M = await import("@/services/MusicEngine");
  M.setQueue(found, 0);
  await M.playSong(found[0].title, found[0].artist, found[0].artwork, found[0].id.startsWith("ai_") ? undefined : `sp_${found[0].id}`);
  return { count: found.length, first: `${found[0].title} by ${found[0].artist}` };
}
