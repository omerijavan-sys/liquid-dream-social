import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { PushNotifications } from "@capacitor/push-notifications";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";

const NotifyConfig = registerPlugin<{ set(o: { token?: string; url?: string; key?: string }): Promise<void>; clear(): Promise<void> }>("NotifyConfig");

const BG_ASKED = "primegram:bg-notify-asked";
/**
 * Many Android phones (Tecno, Infinix, Xiaomi, Samsung…) stop an app's notifications once it is swiped away unless it
 * may run in the background. Ask once, with a clear reason, and open Android's own prompt.
 */
async function askBackground() {
  try {
    if (localStorage.getItem(BG_ASKED)) return;
    const { AuroraDevice, deviceAvailable } = await import("@/services/AuroraDevice");
    if (!deviceAvailable()) return;
    if ((await AuroraDevice.batteryStatus()).unrestricted) { localStorage.setItem(BG_ASKED, "1"); return; }
    localStorage.setItem(BG_ASKED, "1");
    toast("Get notifications when Primegram is closed", {
      description: "Allow Primegram to run in the background so messages, likes and calls still arrive after you swipe the app away.",
      duration: 20000,
      action: { label: "Allow", onClick: () => void AuroraDevice.batteryRequest().catch(() => undefined) },
    });
  } catch { /* older app without the battery helper */ }
}

/** Registers this phone for notifications that arrive when the app is closed (messages, calls, likes, comments, follows). Android app only. */
const NativePush = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [tick, setTick] = useState(0);
  useEffect(() => { const f = () => setTick(t => t + 1); window.addEventListener("prime:push-enable", f); return () => window.removeEventListener("prime:push-enable", f); }, []);
  useEffect(() => {
    if (Capacitor.isNativePlatform() && !user) void NotifyConfig.clear().catch(() => undefined);
    if (!Capacitor.isNativePlatform() || !user) return;
    let cleanup: Array<() => void> = [];
    void (async () => {
      try {
        await PushNotifications.createChannel({ id: "messages", name: "Messages", description: "New message alerts", importance: 5, visibility: 1, vibration: true });
        await PushNotifications.createChannel({ id: "activity", name: "Likes, comments and follows", description: "Activity on your posts and account", importance: 3, visibility: 1, vibration: true });
        await PushNotifications.createChannel({ id: "calls", name: "Incoming calls", description: "Rings when someone calls you", importance: 5, visibility: 1, vibration: true, lights: true });
        const perm = await PushNotifications.checkPermissions();
        const granted = perm.receive === "granted" || (await PushNotifications.requestPermissions()).receive === "granted";
        if (!granted) return;
        void askBackground();
        const reg = await PushNotifications.addListener("registration", async ({ value }) => {
          await (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<unknown>)("register_push_token", { _token: value, _platform: "android" });
          // lets the notification's Reply box send a message while the app is closed
          await NotifyConfig.set({ token: value, url: import.meta.env.VITE_SUPABASE_URL, key: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY }).catch(() => undefined);
        });
        const act = await PushNotifications.addListener("pushNotificationActionPerformed", (a) => {
          const d = a.notification?.data as { type?: string; url?: string } | undefined;
          // an incoming call rings on the home screen as soon as the app opens
          navigate(d?.type === "call" ? "/" : d?.url?.startsWith("/") ? d.url : d?.type === "activity" ? "/notifications" : "/messages");
        });
        cleanup = [() => void reg.remove(), () => void act.remove()];
        await PushNotifications.register();
      } catch { /* Firebase not configured in this build */ }
    })();
    return () => cleanup.forEach((f) => f());
  }, [user?.id, navigate, tick]);
  return null;
};
export default NativePush;
