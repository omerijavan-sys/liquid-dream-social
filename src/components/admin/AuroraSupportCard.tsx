import { useCallback, useEffect, useState } from "react";
import { Bot, Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";

type Settings = { enabled: boolean; daily_limit: number; extra_notes: string };
type LogRow = { id: number; user_id: string; action: string; category: string | null; note: string | null; created_at: string };

const db = supabase as unknown as { from: (t: string) => any };

const LABEL: Record<string, string> = { replied: "Replied", ticket: "Opened ticket", skipped_human: "Left to a person", skipped_limit: "Daily limit", error: "Error" };

/** Admin control for Aurora's auto-replies to messages sent to the official Primegram account. */
const AuroraSupportCard = ({ nameFor }: { nameFor?: (id: string) => string }) => {
  const [s, setS] = useState<Settings | null>(null);
  const [log, setLog] = useState<LogRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState("");
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState<{ reply: string; escalate: boolean; category: string } | null>(null);

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      db.from("support_bot_settings").select("enabled, daily_limit, extra_notes").eq("id", 1).maybeSingle(),
      db.from("support_bot_log").select("id, user_id, action, category, note, created_at").order("created_at", { ascending: false }).limit(25),
    ]);
    if (a.data) setS(a.data as Settings);
    setLog((b.data ?? []) as LogRow[]);
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async (patch: Partial<Settings>) => {
    if (!s) return;
    const next = { ...s, ...patch };
    setS(next); setSaving(true);
    const { error } = await db.from("support_bot_settings").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", 1);
    setSaving(false);
    if (error) { toast.error("Couldn't save"); load(); } else toast.success("Saved");
  };

  const tryIt = async () => {
    if (!test.trim()) return;
    setTesting(true); setPreview(null);
    const { data, error } = await supabase.functions.invoke("aurora-support", { body: { preview: test.trim() } });
    setTesting(false);
    if (error || !data?.reply) { toast.error("Aurora couldn't answer right now"); return; }
    setPreview(data);
  };

  if (!s) return null;
  return (
    <Card className="border-white/10 bg-white/[0.04] backdrop-blur-xl">
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center gap-2">
          <Bot className="h-4 w-4 text-primary" />
          <span className="text-sm font-semibold">Aurora support replies</span>
          <Switch className="ml-auto" checked={s.enabled} disabled={saving} onCheckedChange={(v) => save({ enabled: v })} aria-label="Aurora auto-reply" />
        </div>
        <p className="text-xs text-muted-foreground">When someone messages the official Primegram account, Aurora answers as an AI assistant and opens a ticket below when a person is needed. If you reply yourself, Aurora stays quiet for 30 minutes.</p>

        <div className="grid gap-3 md:grid-cols-[120px_1fr]">
          <label className="text-xs text-muted-foreground">Replies per person per day
            <Input type="number" min={1} max={200} value={s.daily_limit} onChange={(e) => setS({ ...s, daily_limit: Number(e.target.value) })} onBlur={() => save({ daily_limit: Math.min(200, Math.max(1, Math.round(s.daily_limit || 25))) })} />
          </label>
          <label className="text-xs text-muted-foreground">Extra notes for Aurora (prices, policies, how to fix common problems)
            <Textarea rows={3} maxLength={2000} value={s.extra_notes} onChange={(e) => setS({ ...s, extra_notes: e.target.value })} onBlur={() => save({ extra_notes: s.extra_notes })} />
          </label>
        </div>

        <div className="space-y-2 rounded-xl border border-white/10 p-3">
          <p className="text-xs font-medium">Try it (nothing is sent to anyone)</p>
          <div className="flex gap-2">
            <Input placeholder="Type a message a user might send…" value={test} onChange={(e) => setTest(e.target.value)} onKeyDown={(e) => e.key === "Enter" && tryIt()} />
            <Button size="sm" onClick={tryIt} disabled={testing || !test.trim()}>{testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}</Button>
          </div>
          {preview && <p className="whitespace-pre-wrap text-sm">{preview.reply}<span className="mt-1 block text-[11px] text-muted-foreground">{preview.escalate ? `Would open a ticket · ${preview.category}` : `No ticket · ${preview.category}`}</span></p>}
        </div>

        <div className="space-y-1">
          <p className="text-xs font-medium">Recent activity</p>
          {log.length === 0 && <p className="text-xs text-muted-foreground">Nothing yet.</p>}
          {log.map((r) => (
            <div key={r.id} className="flex items-center gap-2 text-xs">
              <span className="w-28 shrink-0 font-medium">{LABEL[r.action] ?? r.action}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{nameFor ? nameFor(r.user_id) : r.user_id.slice(0, 8)}{r.category ? ` · ${r.category}` : ""}{r.note ? ` · ${r.note}` : ""}</span>
              <span className="shrink-0 text-muted-foreground">{new Date(r.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
};
export default AuroraSupportCard;
