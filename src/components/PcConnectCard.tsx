import { useCallback, useEffect, useState } from "react";
import { Copy, Laptop, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

type Device = { id: string; name: string; last_seen: string | null };
// these tables are new, so they are not in the generated types yet
const db = supabase as unknown as { from: (t: string) => any };
const online = (d: Device) => !!d.last_seen && Date.now() - new Date(d.last_seen).getTime() < 60_000;
const cmdFor = (token: string) => `& ([scriptblock]::Create((irm https://primegramx.co.ke/aurora-pc.ps1))) -Token ${token}`;

/** Settings card: connect a Windows PC so Aurora can operate it ("lock my PC", "open Chrome on my PC"). */
const PcConnectCard = () => {
  const [devices, setDevices] = useState<Device[]>([]);
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { data } = await db.from("aurora_devices").select("id,name,last_seen").order("created_at");
    setDevices((data as Device[]) ?? []);
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => void load(), 8000); return () => clearInterval(t); }, [load]);

  const add = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("aurora-pc", { body: { action: "pair", name: "My PC" } });
      if (error || data?.error) throw new Error(data?.error || error?.message || "Couldn't create a connection");
      setToken(data.token); void load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Couldn't create a connection"); }
    finally { setBusy(false); }
  };
  const remove = async (id: string) => { await db.from("aurora_devices").delete().eq("id", id); void load(); toast.success("PC disconnected"); };
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); toast.success("Copied. Paste it into PowerShell on your PC."); } catch { toast.error("Couldn't copy. Select the text and copy it by hand."); } };

  return (
    <section className="rounded-2xl border border-white/10 bg-black/35 p-4 backdrop-blur-xl">
      <div className="flex items-center gap-3">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300"><Laptop className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-foreground">Connect my PC</p>
          <p className="text-xs text-muted-foreground">Let Aurora open apps, lock, change volume and more on your Windows PC.</p>
        </div>
        <button onClick={() => void add()} disabled={busy} className="flex items-center gap-1 rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Add</button>
      </div>

      {token && (
        <div className="mt-3 rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-3 text-xs">
          <p className="font-semibold text-foreground">On your PC: open PowerShell, paste this and press Enter.</p>
          <p className="mt-1 text-muted-foreground">It's your private connection key. Don't share it. It's only shown now.</p>
          <code className="mt-2 block break-all rounded-lg bg-black/60 p-2 text-[11px] text-cyan-200">{cmdFor(token)}</code>
          <button onClick={() => void copy(cmdFor(token))} className="mt-2 flex items-center gap-1 rounded-full bg-white/10 px-3 py-1.5 font-semibold text-foreground"><Copy className="h-3.5 w-3.5" />Copy</button>
        </div>
      )}

      {devices.length > 0 && (
        <ul className="mt-3 space-y-2">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 text-sm">
              <span className={`h-2 w-2 rounded-full ${online(d) ? "bg-emerald-400" : "bg-white/30"}`} />
              <span className="flex-1 truncate text-foreground">{d.name}</span>
              <span className="text-xs text-muted-foreground">{online(d) ? "Online" : "Offline"}</span>
              <button onClick={() => void remove(d.id)} aria-label="Disconnect" className="p-1 text-muted-foreground"><Trash2 className="h-4 w-4" /></button>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[11px] text-muted-foreground">Then say "Hey Aurora, lock my PC" or "open Chrome on my PC". Risky actions (shutdown, closing apps, typing) always ask you to confirm first.</p>
    </section>
  );
};
export default PcConnectCard;
