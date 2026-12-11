import { useEffect, useState } from "react";
import { motion, useMotionValueEvent, useScroll } from "framer-motion";
import { ChevronDown, Heart, MessageCircle, Star, Users, Sparkles, Shield } from "lucide-react";
import { useAdminQueue } from "@/features/admin/useAdminQueue";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
const pLogo = "/icons/x-logo-128.webp";

export type FeedMode = "for_you" | "following" | "favorites";
const MODE_LABEL: Record<FeedMode, string> = { for_you: "For you", following: "Following", favorites: "Favorites" };

/** Unread notifications and messages, refreshed when the app comes back to the front and once a minute. */
const useUnread = (me: string | undefined) => {
  const [counts, setCounts] = useState({ notifications: 0, messages: 0 });
  useEffect(() => {
    if (!me) return;
    let cancelled = false;
    const load = async () => {
      const [n, m] = await Promise.all([
        supabase.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", me).eq("read", false),
        supabase.from("messages").select("id", { count: "exact", head: true }).eq("receiver_id", me).eq("read", false).is("deleted_at", null),
      ]);
      if (!cancelled) setCounts({ notifications: n.count ?? 0, messages: m.count ?? 0 });
    };
    void load();
    const onVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("prime:unread-changed", load);
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("prime:unread-changed", load);
      window.clearInterval(timer);
    };
  }, [me]);
  return counts;
};

/**
 * Instagram-style header: the wordmark (tap it on Home to switch between For you, Following and Favorites)
 * on the left; notifications and messages on the right.
 */
const TopNavBar = ({ feedMode, onFeedModeChange }: { feedMode?: FeedMode; onFeedModeChange?: (m: FeedMode) => void }) => {
  const [collapsed, setCollapsed] = useState(false);
  const { scrollY } = useScroll();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { isModerator, queue } = useAdminQueue();
  const unread = useUnread(user?.id);

  useMotionValueEvent(scrollY, "change", (latest) => {
    const prev = scrollY.getPrevious() ?? 0;
    setCollapsed(latest > 60 && latest > prev);
  });

  const iconBtn = "depth-press relative w-9 h-9 flex items-center justify-center rounded-full";
  const wordmark = (
    <span className="flex items-center gap-1 text-[1.35rem] font-semibold tracking-tight text-foreground">
      Primegram
      {onFeedModeChange && <ChevronDown className="h-4 w-4 text-muted-foreground" />}
    </span>
  );

  return (
    <motion.header
      className="pointer-events-none fixed top-0 left-0 right-0 z-50 safe-area-top px-3 pt-2"
      animate={collapsed ? { y: -88, opacity: 0 } : { y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 400, damping: 34 }}
    >
      {/* Floating Apple-style liquid glass pill, matching the bottom tab bar. */}
      <div className="liquid-glass-elevated pointer-events-auto mx-auto max-w-2xl rounded-[1.75rem] px-2.5 py-1.5">
        <div className="relative z-10 flex items-center justify-between">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("prime:openOrb"))}
            className="h-8 w-8 overflow-hidden rounded-lg depth-press"
            aria-label="Open Aurora"
          >
            <img src={pLogo} alt="" className="h-full w-full object-contain" />
          </button>
          {onFeedModeChange ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label={`Feed: ${MODE_LABEL[feedMode ?? "for_you"]}. Change feed`} className="depth-press">{wordmark}</button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-48">
                <DropdownMenuItem onClick={() => onFeedModeChange("for_you")}><Sparkles className="mr-2 h-4 w-4" />For you{feedMode === "for_you" && " ✓"}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => onFeedModeChange("following")}><Users className="mr-2 h-4 w-4" />Following{feedMode === "following" && " ✓"}</DropdownMenuItem>
                <DropdownMenuItem onClick={() => onFeedModeChange("favorites")}><Star className="mr-2 h-4 w-4" />Favorites{feedMode === "favorites" && " ✓"}</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <button type="button" onClick={() => navigate("/")} className="depth-press">{wordmark}</button>
          )}
        </div>

        <div className="flex items-center gap-1">
          {isModerator && (
            <button className={iconBtn} onClick={() => navigate("/admin")} aria-label={queue?.total ? `Admin console, ${queue.total} waiting` : "Admin console"}>
              <Shield className="h-6 w-6 text-red-400" strokeWidth={1.75} />
              {!!queue?.total && (
                <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white">
                  {queue.total > 9 ? "9+" : queue.total}
                </span>
              )}
            </button>
          )}
          <button className={iconBtn} onClick={() => navigate("/notifications")} aria-label={unread.notifications ? `Notifications, ${unread.notifications} new` : "Notifications"}>
            <Heart className="h-6 w-6 text-foreground" strokeWidth={1.75} />
            {unread.notifications > 0 && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-like" />}
          </button>
          <button className={iconBtn} onClick={() => navigate("/messages")} aria-label={unread.messages ? `Messages, ${unread.messages} unread` : "Messages"}>
            <MessageCircle className="h-6 w-6 text-foreground" strokeWidth={1.75} />
            {unread.messages > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-like px-1 text-[10px] font-bold text-white">
                {unread.messages > 9 ? "9+" : unread.messages}
              </span>
            )}
          </button>
        </div>
        </div>
      </div>
    </motion.header>
  );
};

export default TopNavBar;
