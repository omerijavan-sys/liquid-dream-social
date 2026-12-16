import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Heart, Loader2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { formatDistanceToNowStrict } from "date-fns";
import FollowRequests from "@/components/FollowRequests";
import { FollowButton } from "@/components/FollowListDialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { getBlockedIds } from "@/utils/blocks";
import { toast } from "sonner";

type Row = { id: string; actor_id: string | null; type: string; post_id: string | null; reel_id: string | null; body: string | null; read: boolean; created_at: string };
type Actor = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null };
type Thumb = { id: string; media_url: string | null; thumbnail_url: string | null; media_type: string | null };

const TEXT: Record<string, string> = {
  follow: "started following you.",
  follow_accept: "accepted your follow request.",
  like: "liked your post.",
  reel_like: "liked your reel.",
  comment: "commented on your post",
  mention: "mentioned or tagged you.",
  collab: "invited you to collaborate on a post.",
  collab_accept: "accepted your invite to collaborate.",
  blend_invite: "invited you to a Blend.",
  blend_accept: "accepted your Blend invite.",
  map_share: "can now share their area with you on the Friend Map.",
};

/** Notices from Primegram itself: the whole message is in the body, with no person in front of it. */
const SELF_TYPES = new Set(["verification", "security", "moderation"]);

const sectionFor = (iso: string) => {
  const age = Date.now() - Date.parse(iso);
  if (age < 86400_000) return "Today";
  if (age < 7 * 86400_000) return "This week";
  if (age < 30 * 86400_000) return "This month";
  return "Earlier";
};

/** Activity on your account, Instagram-style: follow requests first, then likes, comments, follows and tags by time. */
const NotificationsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const me = user?.id;
  const [rows, setRows] = useState<Row[]>([]);
  const [actors, setActors] = useState<Map<string, Actor>>(new Map());
  const [thumbs, setThumbs] = useState<Map<string, Thumb>>(new Map());
  const [following, setFollowing] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    void (async () => {
      // Countdown stickers you asked to be reminded about land here once they end.
      await (supabase.rpc as unknown as (f: string) => PromiseLike<unknown>)("claim_countdown_reminders");
      const [{ data }, blocked, { data: follows }] = await Promise.all([
        supabase.from("notifications").select("id, actor_id, type, post_id, reel_id, body, read, created_at")
          .eq("user_id", me).neq("type", "message").neq("type", "follow_request").order("created_at", { ascending: false }).limit(150),
        getBlockedIds(),
        supabase.from("follows").select("following_id").eq("follower_id", me),
      ]);
      const list = ((data ?? []) as Row[]).filter((r) => !r.actor_id || !blocked.has(r.actor_id));
      const actorIds = [...new Set(list.map((r) => r.actor_id).filter((x): x is string => !!x))];
      const postIds = [...new Set(list.map((r) => r.post_id).filter((x): x is string => !!x))];
      const [{ data: profiles }, { data: posts }] = await Promise.all([
        actorIds.length ? supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", actorIds) : Promise.resolve({ data: [] as Actor[] }),
        postIds.length ? supabase.from("posts").select("id, media_url, thumbnail_url, media_type").in("id", postIds) : Promise.resolve({ data: [] as Thumb[] }),
      ]);
      if (cancelled) return;
      setRows(list);
      setActors(new Map((profiles ?? []).map((p) => [p.user_id, p])));
      setThumbs(new Map((posts ?? []).map((p) => [p.id, p])));
      setFollowing(new Set((follows ?? []).map((f) => f.following_id)));
      setLoading(false);
      // Opening the page marks everything read (the heart's dot on Home goes away).
      if (list.some((r) => !r.read)) {
        await supabase.from("notifications").update({ read: true }).eq("user_id", me).eq("read", false).neq("type", "message");
        window.dispatchEvent(new Event("prime:unread-changed"));
      }
    })();
    return () => { cancelled = true; };
  }, [me]);

  const sections = useMemo(() => {
    const out: { title: string; items: Row[] }[] = [];
    for (const r of rows) {
      const t = sectionFor(r.created_at);
      const last = out[out.length - 1];
      if (last?.title === t) last.items.push(r); else out.push({ title: t, items: [r] });
    }
    return out;
  }, [rows]);

  const [collabDone, setCollabDone] = useState<Map<string, "accepted" | "declined">>(new Map());
  const answerCollab = async (r: Row, accept: boolean) => {
    if (!me || !r.post_id) return;
    const db = supabase.from.bind(supabase) as unknown as (t: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const q = db("post_collaborators");
    const { error } = accept
      ? await q.update({ status: "accepted" }).eq("post_id", r.post_id).eq("user_id", me)
      : await q.delete().eq("post_id", r.post_id).eq("user_id", me);
    if (error) { toast.error("That invite isn't available any more"); return; }
    setCollabDone((m) => new Map(m).set(r.id, accept ? "accepted" : "declined"));
    toast.success(accept ? "You're now a collaborator. The post shows on your profile." : "Invite declined");
  };

  const open = (r: Row) => {
    if (r.type === "verification") { navigate("/get-verified"); return; }
    if (r.type === "moderation") { navigate("/appeals"); return; }
    if (r.type === "security") { navigate("/settings"); return; }
    if (r.type === "map_share") { navigate("/friend-map"); return; }
    if (r.type === "blend_invite" || r.type === "blend_accept") { navigate("/blend"); return; }
    if (r.post_id) navigate(`/?post=${r.post_id}`);
    else if (r.reel_id) navigate("/reels");
    else if (r.actor_id) navigate(`/profile/${r.actor_id}`);
  };

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 border-b border-border/40 bg-background/90 backdrop-blur-xl safe-area-top">
        <div className="flex items-center gap-3 px-4 py-3">
          <button onClick={() => navigate(-1)} aria-label="Back" className="depth-press"><ArrowLeft className="w-5 h-5 text-foreground" /></button>
          <h1 className="text-base font-semibold text-foreground">Notifications</h1>
        </div>
      </div>
      <FollowRequests />
      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border-2 border-foreground/70"><Heart className="h-7 w-7 text-foreground" /></div>
          <p className="mb-1 font-semibold text-foreground">Activity on your posts</p>
          <p className="text-sm text-muted-foreground">When someone likes or comments on your posts, follows you or tags you, you'll see it here.</p>
        </div>
      ) : sections.map((sec) => (
        <section key={sec.title} className="border-b border-border/40 py-2">
          <h2 className="px-4 py-2 text-[15px] font-semibold text-foreground">{sec.title}</h2>
          {sec.items.map((r) => {
            const a = r.actor_id ? actors.get(r.actor_id) : undefined;
            const name = a?.username || a?.display_name || "Someone";
            const thumb = r.post_id ? thumbs.get(r.post_id) : undefined;
            const img = thumb?.thumbnail_url || (thumb?.media_type !== "video" ? thumb?.media_url : null);
            return (
              <div key={r.id} className={`flex items-center gap-3 px-4 py-2 ${r.read ? "" : "bg-primary/5"}`}>
                <button type="button" onClick={() => r.actor_id && navigate(`/profile/${r.actor_id}`)} aria-label={`Open ${name}'s profile`} className="shrink-0">
                  {a?.avatar_url ? <img src={a.avatar_url} alt="" className="h-11 w-11 rounded-full object-cover" /> : <span className="flex h-11 w-11 items-center justify-center rounded-full bg-secondary font-semibold">{name[0]?.toUpperCase()}</span>}
                </button>
                <button type="button" onClick={() => open(r)} className="min-w-0 flex-1 text-left text-sm text-foreground">
                  {SELF_TYPES.has(r.type) ? <span className="font-semibold">{r.body}</span> : <><span className="font-semibold">{name}</span> {TEXT[r.type] ?? r.body ?? "interacted with you."}</>}
                  {r.type === "comment" && r.body ? <span className="text-foreground/80">: {r.body}</span> : null}
                  <span className="ml-1 text-muted-foreground">{formatDistanceToNowStrict(new Date(r.created_at))}</span>
                </button>
                {r.type === "collab" && r.post_id ? (
                  collabDone.get(r.id) ? <span className="shrink-0 text-xs text-muted-foreground">{collabDone.get(r.id) === "accepted" ? "Accepted" : "Declined"}</span> : (
                    <div className="flex shrink-0 gap-1.5">
                      <button type="button" onClick={() => void answerCollab(r, true)} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground">Accept</button>
                      <button type="button" onClick={() => void answerCollab(r, false)} className="rounded-lg bg-secondary px-3 py-1.5 text-xs font-semibold text-foreground">Decline</button>
                    </div>
                  )
                ) : r.type === "follow" && r.actor_id ? (
                  <FollowButton targetId={r.actor_id} following={following.has(r.actor_id)} onChange={(v) => setFollowing((s) => { const n = new Set(s); if (v) n.add(r.actor_id!); else n.delete(r.actor_id!); return n; })} />
                ) : img ? (
                  <button type="button" onClick={() => open(r)} aria-label="Open post" className="shrink-0"><img src={img} alt="" className="h-11 w-11 rounded object-cover" /></button>
                ) : null}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
};

export default NotificationsPage;
