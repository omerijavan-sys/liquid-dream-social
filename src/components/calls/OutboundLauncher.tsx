import { useState } from "react";
import { PhoneOutgoing, ShieldCheck, Mic } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { cleanNumber, isE164, placeCarrierCall, type CallSettings, type ProviderStatus } from "@/services/callAssistant";

export interface CallSession { mode: "in_app" | "carrier"; name: string; number: string; objective: string; logId?: string }
interface Props { settings: CallSettings; providers: ProviderStatus; owner: string; onStart: (s: CallSession) => void }

/** Say who to call and why. Aurora only dials after you authorize the exact goal and rules. */
const OutboundLauncher = ({ settings, providers, owner, onStart }: Props) => {
  const [name, setName] = useState(""); const [number, setNumber] = useState(""); const [objective, setObjective] = useState("");
  const [ask, setAsk] = useState(false); const [busy, setBusy] = useState(false);
  const carrier = providers.carrier;
  const field = "w-full rounded-xl bg-background/40 px-3 py-2 text-xs text-foreground outline-none ring-1 ring-white/10 focus:ring-violet-400/60";

  const valid = () => {
    if (objective.trim().length < 5) { toast.error("Tell Aurora what the call is about."); return false; }
    if (carrier && !isE164(number)) { toast.error("Enter a full number with country code, like +254712345678."); return false; }
    return true;
  };
  const review = () => { if (!valid()) return; if (settings.outboundRequireConfirmation) setAsk(true); else void go(); };
  const go = async () => {
    setAsk(false);
    if (!carrier) { onStart({ mode: "in_app", name: name.trim(), number: "", objective: objective.trim() }); return; }
    setBusy(true);
    try {
      const r = await placeCarrierCall({ name: name.trim(), number: cleanNumber(number), objective: objective.trim() });
      onStart({ mode: "carrier", name: name.trim(), number: cleanNumber(number), objective: objective.trim(), logId: r.logId });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  if (!settings.masterEnabled) return <p className="rounded-xl bg-white/5 p-3 text-xs text-muted-foreground">Aurora can't make calls yet. Turn on <b>Let Aurora make and answer calls</b> in the Permissions tab first.</p>;

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-1.5 rounded-xl bg-white/5 p-2.5 text-[11px] text-muted-foreground">
        {carrier ? <PhoneOutgoing className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" /> : <Mic className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-300" />}
        {carrier ? "Real phone calls are connected. Aurora will ring the number you enter."
          : "Free in-app voice call: Aurora talks through this device's speaker and microphone, so hold it near a phone on speaker, or use it to rehearse a call. It can't dial a phone number until a phone service is connected."}
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Who is she calling? (name)" className={field} />
        {carrier && <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="+254712345678" inputMode="tel" className={field} />}
      </div>
      <textarea value={objective} onChange={(e) => setObjective(e.target.value)} rows={2} maxLength={500} placeholder='What should she do? e.g. "Ask if my order is ready"' className={field} />
      <button disabled={busy} onClick={review} className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/30 px-4 py-2 text-xs font-medium text-foreground disabled:opacity-50"><PhoneOutgoing className="h-3.5 w-3.5" />{busy ? "Starting…" : "Review and call"}</button>

      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-400" />Permission check</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p><b>Authorize Aurora to place this call?</b></p>
                <p>To: <b>{name || "the other person"}</b>{carrier && <> · {cleanNumber(number)}</>}<br />Goal: <b>{objective}</b><br />Type: {carrier ? "Real phone call" : "Free in-app voice call"}</p>
                <ul className="list-disc space-y-0.5 pl-5 text-xs">
                  <li>She will start with "Hi, I'm Aurora, {owner}'s AI assistant."</li>
                  <li>She will never share codes, passwords or card details.</li>
                  <li>She will never agree to payments or contracts.</li>
                  <li>The call is transcribed and summarised for you.</li>
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => void go()}>Authorize and call</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};
export default OutboundLauncher;
