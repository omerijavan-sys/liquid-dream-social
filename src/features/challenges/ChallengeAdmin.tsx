import { useState } from "react";
import { toast } from "sonner";
import { table } from "../shared/ui";

/** Admin form to start a weekly challenge (entries are posts/reels with the hashtag; ranked by likes). */
const ChallengeAdmin = () => {
  const [f, setF] = useState({ title: "", description: "", hashtag: "", prize: "", days: "7" });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const tag = f.hashtag.replace(/^#/, "").trim();
    if (f.title.trim().length < 3 || !/^[A-Za-z0-9_]{3,30}$/.test(tag)) { toast.error("Add a title and a hashtag (letters, numbers, _)"); return; }
    setBusy(true);
    const days = Math.min(30, Math.max(1, Number(f.days) || 7));
    const { error } = await table("challenges").insert({ title: f.title.trim(), description: f.description.trim() || null, hashtag: tag, prize: f.prize.trim() || null, ends_at: new Date(Date.now() + days * 86400000).toISOString() });
    setBusy(false);
    if (error) toast.error(error.message); else { toast.success("Challenge is live on everyone's home feed"); setF({ title: "", description: "", hashtag: "", prize: "", days: "7" }); }
  };
  const inp = "w-full rounded-xl bg-white/10 px-3 py-2 text-sm outline-none";
  return (
    <div className="space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <p className="font-semibold">Start a weekly challenge</p>
      <input className={inp} placeholder="Title, e.g. Best dance reel" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
      <input className={inp} placeholder="Hashtag, e.g. PrimeDance" value={f.hashtag} onChange={(e) => setF({ ...f, hashtag: e.target.value })} />
      <textarea className={inp} placeholder="How to enter" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
      <input className={inp} placeholder="Prize (optional)" value={f.prize} onChange={(e) => setF({ ...f, prize: e.target.value })} />
      <input className={inp} placeholder="Days (1-30)" inputMode="numeric" value={f.days} onChange={(e) => setF({ ...f, days: e.target.value.replace(/\D/g, "") })} />
      <button disabled={busy} onClick={() => void save()} className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-2.5 text-sm font-bold text-black disabled:opacity-60">Start challenge</button>
    </div>
  );
};
export default ChallengeAdmin;
