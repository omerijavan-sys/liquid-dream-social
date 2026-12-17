import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { inQuietHours } from "@/features/settings/timeManagement";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import IncomingCallModal from "@/components/IncomingCallModal";
import { playNotificationTone } from "@/hooks/useRingtone";
import { logSecurityEvent } from "@/utils/audit";
import { readPreference } from "@/utils/preferences";
import { isAiAutoReplyEnabled, replyWithAi } from "@/services/aiAutoReply";

interface Ring {
  id: string;
  callerId: string;
  callerName: string;
  audio?: boolean;
}

const showBrowserNotification = async (title: string, body: string, url: string, tag: string, senderId?: string) => {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  try {
    if ("serviceWorker" in navigator) {
      const registration = await navigator.serviceWorker.ready;
      await registration.showNotification(title, {
        body,
        icon: "/favicon.png",
        tag,
        data: { url, senderId },
        actions: senderId ? [
          { action: "reply", title: "Reply" },
          { action: "ai-reply", title: "AI reply" },
        ] : [],
      } as NotificationOptions & { actions?: Array<{ action: string; title: string }> });
      return;
    }
    const notice = new Notification(title, { body, icon: "/favicon.png", tag });
    notice.onclick = () => { window.focus(); window.location.assign(url); notice.close(); };
  } catch (error) {
    console.error("Could not display browser notification:", error);
  }
};

/**
 * App-wide realtime listener: incoming WebRTC calls (with ringtone) and
 * live message / notification toasts with a sound.
 */
const GlobalRealtimeListener = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [ring, setRing] = useState<Ring | null>(null);
  const [gring, setGring] = useState<{ id: string; group: string; audio: boolean } | null>(null);

  // Incoming group calls (RLS only delivers rows for groups I belong to)
  useEffect(() => {
    if (!user) return;
    const ch = supabase.channel(`group-calls-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "group_calls" }, async ({ new: row }) => {
        const r = row as { id: string; group_id: string; started_by: string; audio: boolean };
        if (r.started_by === user.id) return;
        const { data } = await supabase.from("chat_groups" as never).select("name").eq("id", r.group_id).maybeSingle() as { data: { name: string } | null };
        setGring({ id: r.id, group: data?.name ?? "Group", audio: r.audio });
        setTimeout(() => setGring(c => (c?.id === r.id ? null : c)), 45000);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "group_calls" }, ({ new: row }) => {
        const r = row as { id: string; status: string };
        if (r.status === "ended") setGring(c => (c?.id === r.id ? null : c));
      })
      .subscribe();
    return () => { void supabase.removeChannel(ch); };
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) return;

    const showRing = async (row: { id: string; caller_id: string; audio: boolean; status: string; created_at: string }) => {
      if (row.status !== "ringing" || Date.now() - Date.parse(row.created_at) > 45000) return;
      const { data } = await supabase.from("profiles").select("display_name, username").eq("user_id", row.caller_id).maybeSingle();
      const name = data?.display_name || data?.username || "Member";
      setRing({ id: row.id, callerId: row.caller_id, callerName: name, audio: row.audio });
      const prefs = readPreference("notifications", { push: false, calls: true });
      if (prefs.push && prefs.calls !== false && document.hidden) {
        void showBrowserNotification("Incoming Primegram call", name, `/call/${row.caller_id}?incoming=1&call=${row.id}${row.audio ? "&audio=1" : ""}`, row.id);
      }
    };
    const calls = supabase
      .channel(`call-invitations-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_invitations", filter: `receiver_id=eq.${user.id}` }, ({ new: row }) => { void showRing(row as any); })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "call_invitations", filter: `receiver_id=eq.${user.id}` }, ({ new: row }) => {
        if (row.status !== "ringing") setRing(current => current?.id === row.id ? null : current);
      })
      .subscribe();

    const refreshRings = async () => {
      const { data } = await supabase.from("call_invitations").select("*").eq("receiver_id", user.id).eq("status", "ringing")
        .gte("created_at", new Date(Date.now() - 45000).toISOString()).order("created_at", { ascending: false }).limit(1);
      if (data?.[0]) void showRing(data[0]);
      else setRing(null);
    };
    void refreshRings();
    // Realtime delivers rings instantly; this poll is only a safety net, so skip it while the app is in the background
    // and catch up as soon as it is shown again. A ring lasts 45s, so 15s still never misses one.
    const ringPoll = setInterval(() => { if (document.visibilityState === "visible") void refreshRings(); }, 15000);
    const onShown = () => { if (document.visibilityState === "visible") void refreshRings(); };
    document.addEventListener("visibilitychange", onShown);

    const inbox = supabase
      .channel(`inbox-${user.id}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages", filter: `receiver_id=eq.${user.id}` },
        async ({ new: row }: any) => {
          const prefs = readPreference("notifications", { push: false, messages: true });
          if (isAiAutoReplyEnabled(user.id, row.sender_id)) {
            void replyWithAi(user, row).catch(error => {
              console.error("AI auto-reply failed:", error);
              toast.error("AI Mode couldn't send a reply. Check your connection and try again.");
            });
          }
          if (!prefs.messages) return;
          playNotificationTone();
          void logSecurityEvent("realtime", "message_received", row.sender_id, { message_id: row.id });
          const { data } = await supabase
            .from("profiles")
            .select("display_name, username")
            .eq("user_id", row.sender_id)
            .maybeSingle();
          const name = data?.display_name || data?.username || "New message";
          window.dispatchEvent(new Event("prime:unread-changed"));
          if (inQuietHours()) return; // Quiet mode: the message still arrives, without a pop-up
          if (prefs.push && document.hidden) {
            void showBrowserNotification(name, "New message on Primegram", `/messages?to=${encodeURIComponent(row.sender_id)}`, `message-${row.id}`, row.sender_id);
          }
          toast(name, {
            description: String(row.content ?? "").slice(0, 120),
            action: { label: "Open", onClick: () => navigate("/messages") },
          });
        },
      )
      .subscribe();

    let followedIds = new Set<string>();
    const loadFollowedIds = async () => {
      const { data, error } = await supabase.from("follows").select("following_id").eq("follower_id", user.id);
      if (error) {
        console.error("Could not load followed accounts for notifications:", error);
        return;
      }
      followedIds = new Set((data ?? []).map(follow => follow.following_id));
    };
    void loadFollowedIds();
    const updates = supabase
      .channel(`updates-${user.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "posts" }, async ({ new: row }) => {
        if (!followedIds.has(row.user_id)) return;
        const prefs = readPreference("notifications", { push: false, updates: true });
        if (!prefs.updates || inQuietHours()) return;
        const { data } = await supabase.from("profiles").select("display_name, username").eq("user_id", row.user_id).maybeSingle();
        const name = data?.display_name || data?.username || "Someone you follow";
        if (prefs.push && document.hidden) {
          void showBrowserNotification(`${name} shared a post`, "See their latest update on Primegram", "/", `post-${row.id}`);
        } else {
          toast(`${name} shared a post`, {
            description: "See their latest update on Primegram",
            action: { label: "Open", onClick: () => navigate("/") },
          });
        }
      })
      .subscribe();

    return () => {
      clearInterval(ringPoll);
      document.removeEventListener("visibilitychange", onShown);
      supabase.removeChannel(calls);
      supabase.removeChannel(inbox);
      supabase.removeChannel(updates);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  // Safety net: stop ringing as soon as the caller cancels, or after 45s no matter what.
  useEffect(() => {
    if (!ring) return;
    let dead = false;
    const check = async () => {
      const { data } = await supabase.from("call_invitations").select("status, created_at").eq("id", ring.id).maybeSingle();
      if (dead) return;
      if (!data || data.status !== "ringing" || Date.now() - Date.parse(data.created_at) > 45000) setRing(null);
    };
    const t = setInterval(check, 1500);
    const hard = setTimeout(() => setRing(null), 45000);
    return () => { dead = true; clearInterval(t); clearTimeout(hard); };
  }, [ring?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Never overlay the modal while already on a call screen.
  const onCallScreen = location.pathname.startsWith("/call/");

  const decline = () => {
    if (ring && user) {
      void logSecurityEvent("realtime", "call_declined", ring.callerId);
      void supabase.from("call_invitations").update({ status: "declined" }).eq("id", ring.id);
    }
    setRing(null);
  };

  return (<>
    <IncomingCallModal
      isOpen={!!gring && !ring && !onCallScreen}
      callerName={gring ? `${gring.group} · group ${gring.audio ? "voice" : "video"} call` : ""}
      onJoin={() => { if (!gring) return; const g = gring; setGring(null); navigate(`/gcall/${g.id}${g.audio ? "?audio=1" : ""}`); }}
      onDecline={() => setGring(null)}
    />
    <IncomingCallModal
      isOpen={!!ring && !onCallScreen}
      callerName={ring?.callerName || ""}
      onJoin={async () => {
        if (!ring) return;
        const { data, error } = await supabase.from("call_invitations").update({ status: "accepted" }).eq("id", ring.id).eq("status", "ringing").select("id").maybeSingle();
        if (error || !data) { setRing(null); toast.error("This call is no longer available."); return; }
        const target = `/call/${ring.callerId}?incoming=1&call=${ring.id}${ring.audio ? "&audio=1" : ""}`;
        setRing(null);
        navigate(target);
      }}
      onDecline={decline}
    />
  </>);
};

export default GlobalRealtimeListener;
