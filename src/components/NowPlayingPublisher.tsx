import { useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { looseDb } from "@/lib/nowPlayingDb";
import { useAuth } from "@/contexts/AuthContext";
import { useMusic } from "@/services/MusicEngine";

export const shareListening = (): boolean => { try { return localStorage.getItem("share_listening") !== "off"; } catch { return true; } };
export const setShareListening = (on: boolean) => { try { localStorage.setItem("share_listening", on ? "on" : "off"); } catch { /* ignore */ } };

/** Publishes what you're playing so friends can see "Listening now" on your profile. Renders nothing. */
const NowPlayingPublisher = () => {
  const { user } = useAuth();
  const m = useMusic();
  const last = useRef("");
  useEffect(() => {
    if (!user) return;
    const playing = !!m.track && !m.paused && !m.loading && shareListening();
    const key = playing ? m.track!.key : "";
    if (key === last.current) return;
    last.current = key;
    void (async () => {
      try {
        if (playing) await looseDb.from("now_playing").upsert({ user_id: user.id, title: m.track!.title.slice(0, 200), artist: (m.track!.artist ?? "").slice(0, 200), artwork: m.track!.artwork?.slice(0, 500) ?? null, updated_at: new Date().toISOString() });
        else await looseDb.from("now_playing").delete().eq("user_id", user.id);
      } catch { /* best effort */ }
    })();
  }, [user, m.track, m.paused, m.loading]);
  return null;
};
export default NowPlayingPublisher;
