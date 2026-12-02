import { supabase } from "@/integrations/supabase/client";
import { askAurora } from "@/services/auroraChatAi";

/**
 * Aurora gets to know each person: how they like to talk, what they find funny and what they are into.
 * Only the person's own messages are used, a few at a time, and the notes live in their own row
 * (aurora_profiles). They can read, edit, switch off or wipe it in Settings.
 */
const BUF = "aurora_learn_buf";
const EVERY = 6;
let busy = false;

const readBuf = (): string[] => { try { return JSON.parse(localStorage.getItem(BUF) || "[]"); } catch { return []; } };
const writeBuf = (b: string[]) => { try { localStorage.setItem(BUF, JSON.stringify(b.slice(-12))); } catch { /* ignore */ } };

export async function noteTurn(userText: string): Promise<void> {
  const t = userText.trim().replace(/\s+/g, " ").slice(0, 300);
  if (t.length < 6) return;
  const buf = [...readBuf(), t];
  if (buf.length < EVERY || busy) { writeBuf(buf); return; }
  busy = true;
  try {
    const { data: s } = await supabase.auth.getSession();
    const uid = s.session?.user.id; if (!uid) return;
    const { data: row } = await supabase.from("aurora_profiles" as never).select("summary, learn").eq("user_id", uid).maybeSingle() as { data: { summary: string; learn: boolean } | null };
    writeBuf([]);
    if (row && row.learn === false) return;
    const notes = await askAurora(
      "You keep short private notes about one user so you can talk to them in a way they enjoy. Update the notes using their new messages. " +
      "Cover only: how they like to talk (tone, casual or formal, English/Swahili/Sheng mix, emoji use), what kind of humour they enjoy, their hobbies and interests, and the name they like to be called. " +
      "Never record health, religion, politics, sexuality, ethnicity, money, addresses or places they live, other people's private details, passwords, or anything else sensitive. " +
      "Keep what is still true from the current notes, drop what the new messages contradict, and stay under 600 characters. Output only the updated notes as plain text.",
      `Current notes: ${row?.summary || "(none yet)"}\n\nNew messages from the user:\n${buf.map((m) => `- ${m}`).join("\n")}`,
    );
    const clean = notes.replace(/^notes:\s*/i, "").trim().slice(0, 700);
    if (clean.length > 10) await supabase.from("aurora_profiles" as never).upsert({ user_id: uid, summary: clean, updated_at: new Date().toISOString() } as never, { onConflict: "user_id" });
  } catch { /* learning is best effort */ } finally { busy = false; }
}
