import { useCallback, useEffect, useState } from "react";
import { motion } from "framer-motion";
import { ArrowLeft, Heart, MessageCircle, UserPlus, AtSign, Mail, Film } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

/** Real alerts from the notifications table (written by database triggers on follows, likes, comments, mentions and messages). */
type Notification = {
  id: string;
  actor_id: string | null;
  type: "follow" | "like" | "comment" | "mention" | "message" | "reel_like";
  post_id: string | null;
  body: string | null;
  read: boolean;
  created_at: string;
};
type Actor = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null };

const PAGE = 30;
const SAY: Record<Notification["type"], string> = {
  follow: "started following you",
  like: "liked your post",
  reel_like: "liked your reel",
  comment: "commented on your post",
  mention: "mentioned you",
  message: "sent you a message",
};
const ICON = { follow: UserPlus, like: Heart, reel_like: Film, comment: MessageCircle, mention: AtSign, message: Mail } as const;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const table = () => supabase.from("notifications" as never) as any; // not in the generated types yet

const ago = (t: string) => {
  const s = Math.max(1, (Date.now() - Date.parse(t)) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

const NotificationsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [items, setItems] = useState<Notification[]>([]);
  const [actors, setActors] = useState<Record<string, Actor>>({});
  const [loading, setLoading] = useState(true);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState("");

  const addActors = useCallback(async (rows: Notification[]) => {
    const ids = [...new Set(rows.map(r => r.actor_id).filter(Boolean))] as string[];
    if (!ids.length) return;
    const { data } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids);
    setActors(a => ({ ...a, ...Object.fromEntries((data ?? []).map(p => [p.user_id, p as Actor])) }));
  }, []);

  const markRead = useCallback(async () => {
    if (!user) return;
    await table().update({ read: true }).eq("user_id", user.id).eq("read", false);
  }, [user]);

  const load = useCallback(async (before?: string) => {
    if (!user) return;
    setLoading(true);
    setError("");
    let q = table().select("id, actor_id, type, post_id, body, read, created_at").order("created_at", { ascending: false }).limit(PAGE);
    if (before) q = q.lt("created_at", before);
    const { data, error: err } = await q;
    if (err) { setError(err.message); setLoading(false); return; }
    const rows = (data ?? []) as Notification[];
    await addActors(rows);
    setItems(prev => (before ? [...prev, ...rows] : rows));
    setHasMore(rows.length === PAGE);
    setLoading(false);
    if (rows.some(r => !r.read)) void markRead();
  }, [user, addActors, markRead]);

  useEffect(() => { void load(); }, [load]);

  // New alerts arrive live while the page is open.
  useEffect(() => {
    if (!user) return;
    const channel = supabase
      .channel(`notifications-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications", filter: `user_id=eq.${user.id}` }, () => { void load(); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [user, load]);

  const open = (n: Notification) => {
    if (!n.actor_id) return;
    if (n.type === "message") navigate(`/messages?to=${n.actor_id}`);
    else if (n.type === "reel_like") navigate("/reels");
    else navigate(`/profile/${n.actor_id}`);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="liquid-glass-elevated safe-area-top">
        <div className="flex items-center gap-3 px-5 py-4 relative z-10">
          <button onClick={() => navigate(-1)} className="depth-press"><ArrowLeft className="w-5 h-5 text-foreground" /></button>
          <span className="text-headline text-foreground text-base">Notifications</span>
        </div>
      </div>

      {!loading && !error && items.length === 0 && (
        <div className="flex flex-col items-center justify-center py-20 px-6 text-center">
          <div className="w-16 h-16 rounded-3xl liquid-glass flex items-center justify-center mb-4">
            <Heart className="w-8 h-8 text-muted-foreground relative z-10" />
          </div>
          <p className="text-foreground font-semibold mb-1">No notifications yet</p>
          <p className="text-sm text-muted-foreground">Likes, comments, follows, mentions and messages show up here.</p>
        </div>
      )}

      <ul className="px-3 py-3 space-y-2">
        {items.map((n, i) => {
          const a = n.actor_id ? actors[n.actor_id] : undefined;
          const Icon = ICON[n.type] ?? Heart;
          const showBody = n.body && n.type !== "like" && n.type !== "follow" && n.type !== "reel_like";
          return (
            <motion.li key={n.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.02 }}>
              <button onClick={() => open(n)} className={`w-full flex items-center gap-3 rounded-2xl px-3 py-3 text-left depth-press ${n.read ? "liquid-glass-subtle" : "liquid-glass"}`}>
                <div className="relative shrink-0 z-10">
                  {a?.avatar_url
                    ? <img src={a.avatar_url} alt="" loading="lazy" className="w-11 h-11 rounded-full object-cover" />
                    : <div className="w-11 h-11 rounded-full bg-muted flex items-center justify-center font-semibold text-foreground">{(a?.display_name || a?.username || "?").charAt(0).toUpperCase()}</div>}
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-primary flex items-center justify-center"><Icon className="w-3 h-3 text-primary-foreground" /></span>
                </div>
                <div className="min-w-0 flex-1 relative z-10">
                  <p className="text-sm text-foreground break-words">
                    <span className="font-semibold">{a?.username ? `@${a.username}` : "Someone"}</span> {SAY[n.type]}
                  </p>
                  {showBody && <p className="text-xs text-muted-foreground truncate">{n.body}</p>}
                </div>
                <span className="text-[11px] text-muted-foreground shrink-0 relative z-10">{ago(n.created_at)}</span>
                {!n.read && <span className="w-2 h-2 rounded-full bg-primary shrink-0 relative z-10" aria-label="Unread" />}
              </button>
            </motion.li>
          );
        })}
      </ul>

      {error && <p className="text-center text-sm text-muted-foreground px-6 py-6">{error} <button className="underline" onClick={() => void load()}>Try again</button></p>}
      {loading && <p className="text-center text-sm text-muted-foreground py-6">Loading…</p>}
      {!loading && hasMore && (
        <div className="flex justify-center pb-8">
          <button className="rounded-full liquid-glass-subtle px-5 py-2 text-sm text-foreground depth-press" onClick={() => void load(items[items.length - 1]?.created_at)}>Load more</button>
        </div>
      )}
    </div>
  );
};

export default NotificationsPage;
