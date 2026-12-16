import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import HomeReelCard from "@/components/HomeReelCard";
import { PAGE_SIZE, appendUnique, blendError, fetchBlendFeed, leaveBlend, type BlendReel } from "./blend";

/** The shared reel feed. Reels both of you like get a badge; nothing says who liked the rest. */
const BlendFeedPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [reels, setReels] = useState<BlendReel[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(true);
  const [failed, setFailed] = useState(false);
  const [offset, setOffset] = useState(0);

  const load = useCallback(async (from: number) => {
    if (!id) return;
    setLoading(true);
    try {
      const page = await fetchBlendFeed(id, from);
      setReels(r => (from === 0 ? page : appendUnique(r, page)));
      setOffset(from + page.length);
      setMore(page.length >= PAGE_SIZE);
      setFailed(false);
    } catch (e) { setFailed(true); toast.error(blendError(e)); } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(0); }, [load]);

  const leave = async () => {
    if (!id) return;
    try { await leaveBlend(id); toast.success("You left the Blend"); navigate("/blend"); } catch (e) { toast.error(blendError(e)); }
  };

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Blend</h1>
        <button onClick={() => void leave()} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground">Leave Blend</button>
      </div>
      <div className="mx-auto max-w-md p-4">
        {!loading && !failed && reels.length === 0 && (
          <div className="py-16 text-center">
            <p className="font-semibold text-foreground">Nothing to blend yet</p>
            <p className="mt-1 text-sm text-muted-foreground">Like or save some reels, ask your friend to do the same, and check back.</p>
          </div>
        )}
        {failed && reels.length === 0 && <p className="py-16 text-center text-sm text-muted-foreground">This Blend couldn't load. It may have ended.</p>}
        {reels.map(r => (
          <div key={r.id}>
            {r.both_like && <p className="mb-1 ml-2 inline-block rounded-full bg-fuchsia-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-fuchsia-200">You both like this</p>}
            <HomeReelCard reel={r} timeAgo="" />
          </div>
        ))}
        {loading && <p className="py-4 text-center text-sm text-muted-foreground">Loading…</p>}
        {!loading && more && reels.length > 0 && (
          <button onClick={() => void load(offset)} className="mx-auto block rounded-xl bg-secondary px-4 py-2 text-sm font-semibold text-foreground">Show more</button>
        )}
      </div>
    </div>
  );
};

export default BlendFeedPage;
