import { useState } from "react";
import { Plus, X, ShieldCheck, Clock } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { INBOUND_LABELS, isE164, cleanNumber, type CallSettings, type Contact, type InboundMode, type ProviderStatus } from "@/services/callAssistant";

interface Props { settings: CallSettings; providers: ProviderStatus; onChange: (patch: Partial<CallSettings>) => void }
const MODES = Object.keys(INBOUND_LABELS) as InboundMode[];

/** Master switch, who Aurora answers for, her instructions, and the people you've approved. */
const PermissionPanel = ({ settings: s, providers, onChange }: Props) => {
  const [persona, setPersona] = useState(s.assistantPersonaPrompt);
  const [fwd, setFwd] = useState(s.forwardNumber);
  const [inb, setInb] = useState(s.inboundNumber);
  const [c, setC] = useState<Contact>({ name: "", phone: "", customRule: "" });

  const addContact = () => {
    if (!c.name.trim() || !isE164(c.phone)) { toast.error("Add a name and a full number with country code, like +254712345678."); return; }
    onChange({ approvedContacts: [...s.approvedContacts, { name: c.name.trim(), phone: cleanNumber(c.phone), customRule: c.customRule?.trim() || undefined }] });
    setC({ name: "", phone: "", customRule: "" });
  };
  const busy = !!s.busyUntil && new Date(s.busyUntil).getTime() > Date.now();
  const setBusy = (mins: number) => onChange({ busyUntil: mins ? new Date(Date.now() + mins * 60000).toISOString() : null });
  const field = "w-full rounded-xl bg-background/40 px-3 py-2 text-xs text-foreground outline-none ring-1 ring-white/10 focus:ring-violet-400/60";

  return (
    <div className="space-y-4">
      <label className="flex items-center justify-between gap-3 rounded-xl bg-white/5 p-3">
        <span className="text-xs text-foreground"><b>Let Aurora make and answer calls</b><span className="block text-[11px] text-muted-foreground">Off by default. While this is off she cannot place or answer any call.</span></span>
        <Switch checked={s.masterEnabled} onCheckedChange={(v) => onChange({ masterEnabled: v })} />
      </label>

      <div className={s.masterEnabled ? "space-y-4" : "pointer-events-none space-y-4 opacity-50"}>
        <div>
          <p className="mb-1.5 text-xs font-semibold text-foreground">Incoming calls</p>
          <div className="space-y-1.5">
            {MODES.map((m) => (
              <button key={m} onClick={() => onChange({ inboundMode: m })} className={`w-full rounded-xl px-3 py-2 text-left text-xs ring-1 transition ${s.inboundMode === m ? "bg-violet-500/20 ring-violet-400/60" : "bg-white/5 ring-white/10"}`}>
                <b className="text-foreground">{INBOUND_LABELS[m].title}</b><span className="block text-[11px] text-muted-foreground">{INBOUND_LABELS[m].hint}</span>
              </button>
            ))}
          </div>
          {!providers.carrier && s.inboundMode !== "off" && <p className="mt-1.5 text-[11px] text-amber-300/90">Answering real incoming calls needs a connected phone service (below). Without one, only in-app calls work.</p>}
          {s.inboundMode === "auto_answer_when_busy" && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px]"><Clock className="h-3.5 w-3.5 text-violet-300" />
              <span className="text-muted-foreground">{busy ? `Busy until ${new Date(s.busyUntil!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "Not busy right now"}</span>
              {[30, 60, 120].map((m) => <button key={m} onClick={() => setBusy(m)} className="rounded-full bg-white/10 px-2 py-0.5 text-foreground">{m < 60 ? `${m} min` : `${m / 60} h`}</button>)}
              {busy && <button onClick={() => setBusy(0)} className="rounded-full bg-white/10 px-2 py-0.5 text-foreground">I'm free</button>}
            </div>
          )}
        </div>

        <label className="flex items-center justify-between gap-3 text-xs text-foreground">
          <span>Ask me before every call she places<span className="block text-[11px] text-muted-foreground">Shows the goal and rules for you to approve first. Recommended.</span></span>
          <Switch checked={s.outboundRequireConfirmation} onCheckedChange={(v) => onChange({ outboundRequireConfirmation: v })} />
        </label>

        <div>
          <p className="mb-1 text-xs font-semibold text-foreground">Aurora's instructions</p>
          <textarea value={persona} maxLength={1200} rows={3} onChange={(e) => setPersona(e.target.value)} onBlur={() => persona !== s.assistantPersonaPrompt && onChange({ assistantPersonaPrompt: persona })}
            placeholder="e.g. Tell callers I'm busy right now and ask for their name and reason for calling." className={field} />
          <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground"><ShieldCheck className="h-3 w-3 text-emerald-300" />Fixed safety rules always apply: she says she's an AI, never shares codes or passwords, and never agrees to payments or contracts.</p>
        </div>

        {providers.carrier && (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-[11px] text-muted-foreground">Your Aurora number (the one people ring)
              <input value={inb} onChange={(e) => setInb(e.target.value)} onBlur={() => inb !== s.inboundNumber && onChange({ inboundNumber: cleanNumber(inb) })} placeholder="+1…" className={`${field} mt-1`} /></label>
            <label className="text-[11px] text-muted-foreground">Pass calls to my phone on
              <input value={fwd} onChange={(e) => setFwd(e.target.value)} onBlur={() => fwd !== s.forwardNumber && onChange({ forwardNumber: cleanNumber(fwd) })} placeholder="+254…" className={`${field} mt-1`} /></label>
          </div>
        )}

        <div>
          <p className="mb-1.5 text-xs font-semibold text-foreground">Approved contacts</p>
          {s.approvedContacts.length === 0 && <p className="mb-1.5 text-[11px] text-muted-foreground">No one yet. Approved contacts are put through (or greeted by name) and can have their own rule.</p>}
          <ul className="space-y-1.5">
            {s.approvedContacts.map((p, i) => (
              <li key={`${p.phone}-${i}`} className="flex items-start justify-between gap-2 rounded-xl bg-white/5 px-3 py-2 text-xs">
                <span className="text-foreground"><b>{p.name}</b> <span className="text-muted-foreground">{p.phone}</span>{p.customRule && <span className="block text-[11px] text-muted-foreground">{p.customRule}</span>}</span>
                <button aria-label={`Remove ${p.name}`} onClick={() => onChange({ approvedContacts: s.approvedContacts.filter((_, j) => j !== i) })}><X className="h-3.5 w-3.5 text-muted-foreground" /></button>
              </li>
            ))}
          </ul>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-[1fr_1fr]">
            <input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} placeholder="Name" className={field} />
            <input value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} placeholder="+254712345678" inputMode="tel" className={field} />
            <input value={c.customRule} onChange={(e) => setC({ ...c, customRule: e.target.value })} placeholder="Rule for this person (optional)" className={`${field} sm:col-span-2`} />
          </div>
          <button onClick={addContact} className="mt-2 inline-flex items-center gap-1 rounded-full bg-violet-500/25 px-3 py-1.5 text-xs text-foreground"><Plus className="h-3.5 w-3.5" />Add contact</button>
        </div>
      </div>
    </div>
  );
};
export default PermissionPanel;
