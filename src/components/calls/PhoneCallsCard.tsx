import { useCallback, useEffect, useState } from "react";
import { Phone } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DEFAULT_SETTINGS, loadSettings, providerStatus, saveSettings, type CallSettings, type ProviderStatus } from "@/services/callAssistant";
import PermissionPanel from "./PermissionPanel";
import OutboundLauncher, { type CallSession } from "./OutboundLauncher";
import LiveCallScreen from "./LiveCallScreen";
import CallLogs from "./CallLogs";

/** Settings → "Phone & Calls": permissions, place a call, live call, and call history. */
const PhoneCallsCard = () => {
  const { user } = useAuth();
  const [settings, setSettings] = useState<CallSettings>(DEFAULT_SETTINGS);
  const [providers, setProviders] = useState<ProviderStatus>({ carrier: false, vapi: false, vapiNumber: false, twilio: false, mode: "in_app" });
  const [owner, setOwner] = useState("my user");
  const [session, setSession] = useState<CallSession | null>(null);
  const [logsKey, setLogsKey] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!user) return;
    void (async () => {
      const [s, p, prof] = await Promise.all([
        loadSettings(user.id), providerStatus(),
        supabase.from("profiles").select("display_name, username").eq("user_id", user.id).maybeSingle(),
      ]);
      setSettings(s); setProviders(p); setOwner(prof.data?.display_name || prof.data?.username || "my user"); setReady(true);
    })();
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = useCallback(async (patch: Partial<CallSettings>) => {
    if (!user) return;
    const prev = settings; setSettings({ ...settings, ...patch });
    if (!(await saveSettings(user.id, patch))) { setSettings(prev); toast.error("Couldn't save that"); }
  }, [user, settings]);

  if (!user || !ready) return null;
  return (
    <section className="rounded-2xl lg p-4">
      <div className="mb-1 flex items-center gap-2"><Phone className="h-4 w-4 text-emerald-300" /><h2 className="text-xs font-semibold text-foreground">Phone &amp; Calls</h2></div>
      <p className="mb-3 text-[11px] text-muted-foreground">
        Let Aurora make and screen calls for you, only as far as you allow.{" "}
        <span className={providers.carrier ? "text-emerald-300" : "text-amber-300/90"}>{providers.carrier ? "Phone service connected." : "No phone service connected: using free in-app calls."}</span>
      </p>
      {session ? (
        <LiveCallScreen session={session} settings={settings} owner={owner} uid={user.id} onClose={() => { setSession(null); setLogsKey((k) => k + 1); }} />
      ) : (
        <Tabs defaultValue="permissions">
          <TabsList className="mb-3 grid w-full grid-cols-3"><TabsTrigger value="permissions">Permissions</TabsTrigger><TabsTrigger value="call">Call</TabsTrigger><TabsTrigger value="logs">Logs</TabsTrigger></TabsList>
          <TabsContent value="permissions"><PermissionPanel settings={settings} providers={providers} onChange={(p) => void change(p)} /></TabsContent>
          <TabsContent value="call"><OutboundLauncher settings={settings} providers={providers} owner={owner} onStart={setSession} /></TabsContent>
          <TabsContent value="logs"><CallLogs refreshKey={logsKey} /></TabsContent>
        </Tabs>
      )}
    </section>
  );
};
export default PhoneCallsCard;
