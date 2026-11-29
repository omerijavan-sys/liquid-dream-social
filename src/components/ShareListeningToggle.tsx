import { useState } from "react";
import { Music2 } from "lucide-react";
import { shareListening, setShareListening } from "./NowPlayingPublisher";
import { supabase } from "@/integrations/supabase/client";
import { looseDb } from "@/lib/nowPlayingDb";
import { useAuth } from "@/contexts/AuthContext";

const ShareListeningToggle = () => {
  const { user } = useAuth();
  const [on, setOn] = useState(shareListening());
  const flip = () => { const n = !on; setOn(n); setShareListening(n); if (!n && user) void looseDb.from("now_playing").delete().eq("user_id", user.id); };
  return (
    <button onClick={flip} className="flex w-full items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left text-sm">
      <span className="flex items-center gap-2"><Music2 className="h-4 w-4" />Show what I'm listening to on my profile</span>
      <span className={`rounded-full px-2 py-0.5 text-xs ${on ? "bg-amber-300/25 text-amber-100" : "bg-white/10 text-white/60"}`}>{on ? "On" : "Off"}</span>
    </button>
  );
};
export default ShareListeningToggle;
