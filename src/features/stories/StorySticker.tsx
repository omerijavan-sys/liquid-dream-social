import { useCallback, useEffect, useState } from "react";
import { BarChart3, Bell, HelpCircle, Hourglass, Plus, Sparkles, SlidersHorizontal, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { DateTimeField } from "@/components/DateField";

export type StickerType = "poll" | "quiz" | "question" | "slider" | "countdown" | "add_yours";
export type StorySticker = {
  type: StickerType;
  question?: string;
  options?: string[];
  correct?: number;
  emoji?: string;
  ends_at?: string;
  prompt?: string;
  root?: string;
};
type Results = { mine: { choice?: number; value?: number; text?: string; remind?: boolean } | null; total?: number; counts?: Record<string, number>; average?: number | null; joined?: number | null };

const db = supabase as unknown as { from: (t: string) => any; rpc: (f: string, a: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> };

const TYPES: { id: StickerType; label: string; icon: typeof BarChart3 }[] = [
  { id: "poll", label: "Poll", icon: BarChart3 },
  { id: "quiz", label: "Quiz", icon: Sparkles },
  { id: "question", label: "Questions", icon: HelpCircle },
  { id: "slider", label: "Emoji slider", icon: SlidersHorizontal },
  { id: "countdown", label: "Countdown", icon: Hourglass },
  { id: "add_yours", label: "Add Yours", icon: Plus },
];

/** Makes a sticker ready to save, or returns an error message. */
export const cleanSticker = (s: StorySticker | null): { sticker: StorySticker | null; error?: string } => {
  if (!s) return { sticker: null };
  const q = (s.question ?? "").trim().slice(0, 120);
  if (s.type === "poll" || s.type === "quiz") {
    const options = (s.options ?? []).map(o => o.trim().slice(0, 40)).filter(Boolean).slice(0, 4);
    if (options.length < 2) return { sticker: null, error: "Add at least 2 answers" };
    if (!q) return { sticker: null, error: "Ask a question" };
    const correct = s.type === "quiz" ? Math.min(Math.max(s.correct ?? 0, 0), options.length - 1) : undefined;
    return { sticker: { type: s.type, question: q, options, ...(correct !== undefined ? { correct } : {}) } };
  }
  if (s.type === "question") return { sticker: { type: "question", question: q || "Ask me a question" } };
  if (s.type === "slider") return { sticker: { type: "slider", question: q || "How much?", emoji: (s.emoji || "😍").slice(0, 4) } };
  if (s.type === "countdown") {
    const at = s.ends_at ? new Date(s.ends_at) : null;
    if (!at || Number.isNaN(at.getTime()) || at.getTime() < Date.now()) return { sticker: null, error: "Pick a time in the future" };
    return { sticker: { type: "countdown", question: q || "Countdown", ends_at: at.toISOString() } };
  }
  const prompt = (s.prompt ?? "").trim().slice(0, 80);
  if (!prompt) return { sticker: null, error: "Write the Add Yours prompt" };
  return { sticker: { type: "add_yours", prompt, ...(s.root ? { root: s.root } : {}) } };
};

/** Pick and fill in a sticker while making a story. */
export const StickerComposer = ({ value, onChange }: { value: StorySticker | null; onChange: (s: StorySticker | null) => void }) => {
  const set = (patch: Partial<StorySticker>) => onChange({ ...(value as StorySticker), ...patch });
  const input = "w-full rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-primary";
  return (
    <div className="space-y-2 rounded-2xl border border-border bg-card p-3">
      <div className="flex flex-wrap gap-1.5">
        {TYPES.map(t => (
          <button key={t.id} type="button" disabled={!!value?.root} onClick={() => onChange(value?.type === t.id ? null : { type: t.id, options: t.id === "poll" || t.id === "quiz" ? ["", ""] : undefined, emoji: t.id === "slider" ? "😍" : undefined })}
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${value?.type === t.id ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"}`}>
            <t.icon className="h-3.5 w-3.5" />{t.label}
          </button>
        ))}
      </div>
      {value && value.type !== "add_yours" && (
        <input value={value.question ?? ""} onChange={e => set({ question: e.target.value })} maxLength={120} className={input}
          placeholder={value.type === "question" ? "Ask me a question" : value.type === "countdown" ? "Countdown name" : value.type === "slider" ? "How much do you love…?" : "Ask a question"} aria-label="Sticker question" />
      )}
      {value && (value.type === "poll" || value.type === "quiz") && (
        <div className="space-y-1.5">
          {(value.options ?? []).map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              {value.type === "quiz" && <input type="radio" name="quiz-correct" checked={(value.correct ?? 0) === i} onChange={() => set({ correct: i })} aria-label={`Answer ${i + 1} is correct`} />}
              <input value={o} onChange={e => { const next = [...(value.options ?? [])]; next[i] = e.target.value; set({ options: next }); }} maxLength={40} className={input} placeholder={`Answer ${i + 1}`} aria-label={`Answer ${i + 1}`} />
              {(value.options ?? []).length > 2 && <button type="button" aria-label="Remove answer" onClick={() => set({ options: (value.options ?? []).filter((_, j) => j !== i), correct: 0 })}><X className="h-4 w-4 text-muted-foreground" /></button>}
            </div>
          ))}
          {(value.options ?? []).length < 4 && <button type="button" onClick={() => set({ options: [...(value.options ?? []), ""] })} className="text-xs font-semibold text-primary">+ Add answer</button>}
          {value.type === "quiz" && <p className="text-[11px] text-muted-foreground">Tick the right answer.</p>}
        </div>
      )}
      {value?.type === "slider" && (
        <input value={value.emoji ?? ""} onChange={e => set({ emoji: e.target.value })} maxLength={4} className={`${input} w-20 text-center text-xl`} aria-label="Slider emoji" />
      )}
      {value?.type === "countdown" && (
        <DateTimeField value={value.ends_at ?? ""} onChange={v => set({ ends_at: v })} className={input} aria-label="Countdown ends" />
      )}
      {value?.type === "add_yours" && (
        <input value={value.prompt ?? ""} disabled={!!value.root} onChange={e => set({ prompt: e.target.value })} maxLength={80} className={input} placeholder="e.g. Show your favourite meal" aria-label="Add Yours prompt" />
      )}
    </div>
  );
};

const left = (iso: string) => {
  const ms = Date.parse(iso) - Date.now();
  if (ms <= 0) return "Ended";
  const d = Math.floor(ms / 86400000), h = Math.floor(ms / 3600000) % 24, m = Math.floor(ms / 60000) % 60;
  return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
};

/** The sticker on a story you're watching. Answers save straight away; results show once you've answered. */
export const StickerView = ({ postId, sticker, mine, onPause, onAddYours }: { postId: string; sticker: StorySticker; mine: boolean; onPause: (p: boolean) => void; onAddYours: (s: StorySticker) => void }) => {
  const [res, setRes] = useState<Results | null>(null);
  const [text, setText] = useState("");
  const [slide, setSlide] = useState(50);
  const [answers, setAnswers] = useState<{ text: string; name: string }[] | null>(null);
  const load = useCallback(async () => {
    const { data } = await db.rpc("story_sticker_results", { _post: postId });
    setRes((data as Results | null) ?? { mine: null });
  }, [postId]);
  useEffect(() => { setRes(null); setAnswers(null); void load(); }, [load]);

  const answer = async (a: Record<string, unknown>) => {
    if (mine) return;
    const { error } = await db.from("story_sticker_responses").insert({ post_id: postId, user_id: (await supabase.auth.getUser()).data.user?.id, answer: a });
    if (error && !String(error.message).includes("duplicate")) { toast.error(error.message); return; }
    void load();
  };
  const seeReplies = async () => {
    onPause(true);
    const { data } = await db.from("story_sticker_responses").select("user_id, answer").eq("post_id", postId).order("created_at", { ascending: false }).limit(100);
    const rows = (data ?? []) as { user_id: string; answer: { text?: string } }[];
    const ids = [...new Set(rows.map(r => r.user_id))];
    const { data: profs } = ids.length ? await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids) : { data: [] };
    const nm = new Map((profs ?? []).map(p => [p.user_id, p.username || p.display_name || "user"]));
    setAnswers(rows.filter(r => r.answer?.text).map(r => ({ text: r.answer.text!, name: nm.get(r.user_id) ?? "user" })));
  };

  const answered = !!res?.mine || mine;
  const total = res?.total ?? 0;
  const card = "pointer-events-auto w-[78%] max-w-xs rounded-2xl bg-white/95 p-3 text-center text-black shadow-2xl";
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  let body: React.ReactNode = null;
  if (sticker.type === "poll" || sticker.type === "quiz") {
    body = (
      <div className={card} onClick={stop} onPointerDown={stop} onPointerUp={stop}>
        <p className="mb-2 text-sm font-bold">{sticker.question}</p>
        <div className="space-y-1.5">
          {(sticker.options ?? []).map((o, i) => {
            const n = res?.counts?.[String(i)] ?? 0;
            const pct = total ? Math.round((n / total) * 100) : 0;
            const picked = res?.mine?.choice === i;
            const right = sticker.type === "quiz" && answered && sticker.correct === i;
            const wrong = sticker.type === "quiz" && picked && sticker.correct !== i;
            return (
              <button key={i} type="button" disabled={answered} onClick={() => void answer({ choice: i })}
                className={`relative w-full overflow-hidden rounded-xl border px-3 py-2 text-left text-sm font-semibold ${right ? "border-emerald-500" : wrong ? "border-red-500" : "border-black/10"}`}>
                {answered && <span className={`absolute inset-y-0 left-0 ${right ? "bg-emerald-200" : wrong ? "bg-red-200" : picked ? "bg-sky-200" : "bg-black/10"}`} style={{ width: `${pct}%` }} />}
                <span className="relative flex justify-between gap-2"><span>{o}</span>{answered && <span>{pct}%</span>}</span>
              </button>
            );
          })}
        </div>
        {answered && <p className="mt-1.5 text-[11px] text-black/50">{total} {total === 1 ? "vote" : "votes"}</p>}
      </div>
    );
  } else if (sticker.type === "slider") {
    body = (
      <div className={card} onClick={stop} onPointerDown={stop} onPointerUp={stop}>
        <p className="mb-2 text-sm font-bold">{sticker.question}</p>
        {answered ? (
          <p className="text-sm">{sticker.emoji} Average {res?.average ?? 0}% · {total} {total === 1 ? "answer" : "answers"}</p>
        ) : (
          <>
            <input type="range" min={0} max={100} value={slide} onChange={e => setSlide(Number(e.target.value))} onPointerDown={() => onPause(true)}
              onPointerUp={() => { onPause(false); void answer({ value: slide }); }} className="w-full accent-pink-500" aria-label="Slide to answer" />
            <span className="text-3xl" style={{ fontSize: `${18 + slide / 4}px` }}>{sticker.emoji}</span>
          </>
        )}
      </div>
    );
  } else if (sticker.type === "question") {
    body = (
      <div className={card} onClick={stop} onPointerDown={stop} onPointerUp={stop}>
        <p className="mb-2 text-sm font-bold">{sticker.question}</p>
        {mine ? (
          <button type="button" onClick={() => void seeReplies()} className="w-full rounded-xl bg-black py-2 text-xs font-semibold text-white">See {total} {total === 1 ? "reply" : "replies"}</button>
        ) : res?.mine ? (
          <p className="text-xs text-black/60">Sent ✓</p>
        ) : (
          <form onSubmit={e => { e.preventDefault(); if (text.trim()) { void answer({ text }); setText(""); onPause(false); } }} className="flex gap-1.5">
            <input value={text} onChange={e => setText(e.target.value)} onFocus={() => onPause(true)} onBlur={() => onPause(false)} maxLength={300} placeholder="Type something…" className="min-w-0 flex-1 rounded-xl bg-black/5 px-3 py-2 text-sm outline-none" aria-label="Your answer" />
            <button className="rounded-xl bg-black px-3 text-xs font-semibold text-white">Send</button>
          </form>
        )}
      </div>
    );
  } else if (sticker.type === "countdown" && sticker.ends_at) {
    body = (
      <div className={card} onClick={stop} onPointerDown={stop} onPointerUp={stop}>
        <p className="text-sm font-bold">{sticker.question}</p>
        <p className="my-1 text-2xl font-black tabular-nums">{left(sticker.ends_at)}</p>
        <p className="text-[11px] text-black/50">{new Date(sticker.ends_at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}</p>
        {!mine && (
          <button type="button" disabled={!!res?.mine} onClick={() => void answer({ remind: true })} className="mt-2 inline-flex items-center gap-1 rounded-full bg-black px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60">
            <Bell className="h-3.5 w-3.5" />{res?.mine ? "Reminder on" : "Remind me"}
          </button>
        )}
        {mine && <p className="mt-1 text-[11px] text-black/50">{total} {total === 1 ? "person" : "people"} will be reminded</p>}
      </div>
    );
  } else if (sticker.type === "add_yours") {
    body = (
      <div className={card} onClick={stop} onPointerDown={stop} onPointerUp={stop}>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-black/50">Add Yours</p>
        <p className="my-1 text-sm font-bold">{sticker.prompt}</p>
        <button type="button" onClick={() => onAddYours({ type: "add_yours", prompt: sticker.prompt, root: sticker.root ?? postId })} className="w-full rounded-xl bg-black py-2 text-xs font-semibold text-white">
          Add yours{res?.joined ? ` · ${res.joined} joined` : ""}
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="pointer-events-none absolute inset-x-0 top-[38%] z-20 flex justify-center">{body}</div>
      {answers && (
        <div className="absolute inset-0 z-40 flex items-end bg-black/50" onClick={() => { setAnswers(null); onPause(false); }}>
          <div onClick={stop} className="max-h-[60%] w-full overflow-y-auto rounded-t-3xl bg-background p-4">
            <p className="mb-2 text-sm font-semibold text-foreground">Replies to "{sticker.question}"</p>
            {answers.length === 0 ? <p className="text-sm text-muted-foreground">No replies yet.</p> : answers.map((a, i) => (
              <div key={i} className="mb-2 rounded-xl bg-secondary px-3 py-2 text-sm text-foreground"><b>@{a.name}</b> {a.text}</div>
            ))}
          </div>
        </div>
      )}
    </>
  );
};
