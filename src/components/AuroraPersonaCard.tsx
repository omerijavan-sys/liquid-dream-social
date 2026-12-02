import { useEffect, useState } from "react";
import { Smile, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const LEVELS = ["Serious", "A little fun", "Playful", "Funny", "Very funny", "Stand-up comedian"];
type Row = { summary: string; humor: number; learn: boolean };

/** Settings: how funny Aurora is, and what she has learned about you. You can edit it, turn learning off or wipe it. */
const AuroraPersonaCard = () => {
  const { user } = useAuth();
  const [row, setRow] = useState<Row>({ summary: "", humor: 4, learn: true });
  const [draft, setDraft] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      const { data } = await supabase.from("aurora_profiles" as never).select("summary, humor, learn").eq("user_id", user.id).maybeSingle() as { data: Row | null };
      if (data) { setRow(data); setDraft(data.summary); }
      setReady(true);
    })();
  }, [user]);

  const save = async (patch: Partial<Row>) => {
    if (!user) return;
    const next = { ...row, ...patch };
    setRow(next);
    const { error } = await supabase.from("aurora_profiles" as never).upsert({ user_id: user.id, ...patch, updated_at: new Date().toISOString() } as never, { onConflict: "user_id" });
    if (error) toast.error("Couldn't save that");
  };
  const forget = async () => {
    await save({ summary: "" }); setDraft(""); try { localStorage.removeItem("aurora_learn_buf"); } catch { /* ignore */ }
    toast.success("Aurora forgot what she learned about you");
  };

  if (!user || !ready) return null;
  return (
    <section className="rounded-2xl lg p-4">
      <div className="mb-1 flex items-center gap-2"><Smile className="h-4 w-4 text-violet-300" /><h2 className="text-xs font-semibold text-foreground">Aurora's personality</h2></div>
      <p className="mb-3 text-[11px] text-muted-foreground">How funny she is, and what she remembers about how you like to chat.</p>

      <label className="block text-xs text-foreground">Humour: <b>{LEVELS[row.humor]}</b>
        <input type="range" min={0} max={5} step={1} value={row.humor} onChange={(e) => setRow({ ...row, humor: Number(e.target.value) })} onPointerUp={() => void save({ humor: row.humor })} onKeyUp={() => void save({ humor: row.humor })} className="mt-1 w-full accent-violet-400" />
      </label>

      <label className="mt-3 flex items-center justify-between gap-3 text-xs text-foreground">
        <span>Let Aurora learn my style and interests<span className="block text-[11px] text-muted-foreground">Uses only your own messages to her. Never health, religion, money or other sensitive things.</span></span>
        <input type="checkbox" checked={row.learn} onChange={(e) => void save({ learn: e.target.checked })} className="h-5 w-5 accent-violet-400" />
      </label>

      <label className="mt-3 block text-xs text-foreground">What Aurora knows about you
        <textarea value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={() => { if (draft !== row.summary) void save({ summary: draft.slice(0, 900) }); }} rows={4} placeholder="Nothing yet. Chat with Aurora and she'll pick it up. You can also type your own notes here." className="mt-1 w-full rounded-xl lg-control p-2 text-xs outline-none" />
      </label>
      <button onClick={() => void forget()} className="mt-2 inline-flex items-center gap-1 text-[11px] text-destructive"><Trash2 className="h-3.5 w-3.5" /> Forget everything</button>
    </section>
  );
};
export default AuroraPersonaCard;
