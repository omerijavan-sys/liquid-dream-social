import { useEffect, useState } from "react";
import { SENSITIVITY_LABELS, type Sensitivity } from "@/features/settings/sensitiveContent";
import { AtSign, CalendarClock, ChevronDown, Lock, MapPin, Settings2, ShoppingBag, Type, Users, X } from "lucide-react";
import { formatKes, myProducts, type Product } from "@/features/shop/shop";
import { Switch } from "@/components/ui/switch";
import { DateTimeField } from "@/components/DateField";
import { personName, searchPeople, type Person } from "@/lib/people";

export type ComposerExtrasValue = { tags: Person[]; location: string; altText: string; hideLikes: boolean; commentsOff: boolean; scheduleAt: string; collabs: Person[]; products: string[]; sensitivity: Sensitivity };
export const EMPTY_EXTRAS: ComposerExtrasValue = { tags: [], location: "", altText: "", hideLikes: false, commentsOff: false, scheduleAt: "", collabs: [], products: [], sensitivity: 0 };

/** datetime-local value for a Date, in local time. */
const localInput = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

/** Instagram's options under the caption: tag people, add location, alt text and advanced settings. */
const ComposerExtras = ({ value, onChange, hasMedia, me, canSchedule = false, onLockedSchedule }: { value: ComposerExtrasValue; onChange: (v: ComposerExtrasValue) => void; hasMedia: boolean; me?: string; canSchedule?: boolean; onLockedSchedule?: () => void }) => {
  const [open, setOpen] = useState<null | "tags" | "collab" | "products" | "location" | "alt" | "advanced" | "schedule">(null);
  const [catalog, setCatalog] = useState<Product[] | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);
  const set = (patch: Partial<ComposerExtrasValue>) => onChange({ ...value, ...patch });

  useEffect(() => {
    if ((open !== "tags" && open !== "collab") || !query.trim()) { setResults([]); return; }
    const taken = open === "tags" ? value.tags : value.collabs;
    const t = window.setTimeout(() => void searchPeople(query, 10).then((r) => setResults(r.filter((p) => p.user_id !== me && !taken.some((x) => x.user_id === p.user_id)))), 250);
    return () => window.clearTimeout(t);
  }, [query, open, me, value.tags, value.collabs]);
  useEffect(() => { setQuery(""); }, [open]);
  useEffect(() => {
    if (open === "products" && me && catalog === null) void myProducts(me).then((p) => setCatalog(p.filter((x) => x.active)));
  }, [open, me, catalog]);

  const row = (key: typeof open, Icon: typeof AtSign, label: string, summary: string) => (
    <button type="button" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}
      className="flex w-full items-center gap-3 px-4 py-3 text-left">
      <Icon className="h-5 w-5 text-foreground" />
      <span className="flex-1 text-sm text-foreground">{label}</span>
      {summary && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{summary}</span>}
      <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open === key ? "rotate-180" : ""}`} />
    </button>
  );

  return (
    <div className="liquid-glass relative z-10 divide-y divide-white/10 overflow-hidden rounded-2xl">
      {row("tags", AtSign, "Tag people", value.tags.map((t) => personName(t)).join(", "))}
      {open === "tags" && (
        <div className="space-y-2 px-4 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {value.tags.map((t) => (
              <span key={t.user_id} className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs text-primary">
                {personName(t)}
                <button type="button" aria-label={`Untag ${personName(t)}`} onClick={() => set({ tags: value.tags.filter((x) => x.user_id !== t.user_id) })}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
          {value.tags.length < 20 && (
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search for a person" aria-label="Search people to tag"
              className="w-full rounded-xl bg-secondary/50 px-3 py-2 text-sm text-foreground outline-none" />
          )}
          {results.map((p) => (
            <button key={p.user_id} type="button" onClick={() => { set({ tags: [...value.tags, p] }); setQuery(""); }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary">
              {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-7 w-7 rounded-full object-cover" /> : <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-xs">{personName(p)[0]}</span>}
              <span className="min-w-0 flex-1 truncate">{p.username || p.display_name}</span>
            </button>
          ))}
        </div>
      )}
      {row("collab", Users, "Invite collaborator", value.collabs.map((t) => personName(t)).join(", "))}
      {open === "collab" && (
        <div className="space-y-2 px-4 pb-3">
          <p className="text-xs text-muted-foreground">Your post shows on their profile and their followers' feeds once they accept. Up to 3 people.</p>
          <div className="flex flex-wrap gap-1.5">
            {value.collabs.map((t) => (
              <span key={t.user_id} className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs text-primary">
                {personName(t)}
                <button type="button" aria-label={`Remove ${personName(t)}`} onClick={() => set({ collabs: value.collabs.filter((x) => x.user_id !== t.user_id) })}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
          {value.collabs.length < 3 && (
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search for a person" aria-label="Search people to invite"
              className="w-full rounded-xl bg-secondary/50 px-3 py-2 text-sm text-foreground outline-none" />
          )}
          {results.map((p) => (
            <button key={p.user_id} type="button" onClick={() => { set({ collabs: [...value.collabs, p] }); setQuery(""); }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary">
              {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-7 w-7 rounded-full object-cover" /> : <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-xs">{personName(p)[0]}</span>}
              <span className="min-w-0 flex-1 truncate">{p.username || p.display_name}</span>
            </button>
          ))}
        </div>
      )}
      {hasMedia && row("products", ShoppingBag, "Tag products", value.products.length ? `${value.products.length} tagged` : "")}
      {hasMedia && open === "products" && (
        <div className="space-y-2 px-4 pb-3">
          {catalog === null ? <p className="text-xs text-muted-foreground">Loading your shop…</p>
            : catalog.length === 0 ? <p className="text-xs text-muted-foreground">You have no products yet. Add them from the Shop tab on your profile.</p>
            : catalog.map((p) => {
              const on = value.products.includes(p.id);
              return (
                <button key={p.id} type="button" aria-pressed={on} disabled={!on && value.products.length >= 5}
                  onClick={() => set({ products: on ? value.products.filter((x) => x !== p.id) : [...value.products, p.id] })}
                  className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm disabled:opacity-40 ${on ? "bg-primary/15" : "hover:bg-secondary"}`}>
                  <img src={p.image_url} alt="" className="h-9 w-9 rounded-md object-cover" />
                  <span className="min-w-0 flex-1 truncate">{p.title}</span>
                  <span className="text-xs text-muted-foreground">{formatKes(p.price_kes)}</span>
                </button>
              );
            })}
        </div>
      )}
      {row("location", MapPin, "Add location", value.location)}
      {open === "location" && (
        <div className="px-4 pb-3">
          <input value={value.location} onChange={(e) => set({ location: e.target.value.slice(0, 80) })} placeholder="e.g. Nairobi, Kenya" aria-label="Location"
            className="w-full rounded-xl bg-secondary/50 px-3 py-2 text-sm text-foreground outline-none" />
        </div>
      )}
      {hasMedia && row("alt", Type, "Alt text", value.altText ? "Added" : "")}
      {hasMedia && open === "alt" && (
        <div className="px-4 pb-3">
          <textarea value={value.altText} onChange={(e) => set({ altText: e.target.value.slice(0, 1000) })} rows={2}
            placeholder="Describe your photo for people who are blind or have low vision" aria-label="Alt text"
            className="w-full resize-none rounded-xl bg-secondary/50 px-3 py-2 text-sm text-foreground outline-none" />
        </div>
      )}
      {canSchedule ? row("schedule", CalendarClock, "Schedule", value.scheduleAt ? new Date(value.scheduleAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "")
        : (
          <button type="button" onClick={onLockedSchedule} className="flex w-full items-center gap-3 px-4 py-3 text-left">
            <CalendarClock className="h-5 w-5 text-foreground" />
            <span className="flex-1 text-sm text-foreground">Schedule</span>
            <span className="flex items-center gap-1 text-xs text-muted-foreground"><Lock className="h-3 w-3" />Premium Pro</span>
          </button>
        )}
      {canSchedule && open === "schedule" && (
        <div className="space-y-2 px-4 pb-3">
          <DateTimeField value={value.scheduleAt} min={localInput(new Date(Date.now() + 5 * 60000))} max={localInput(new Date(Date.now() + 30 * 86400000))}
            onChange={(v) => set({ scheduleAt: v })} aria-label="Publish at"
            className="rounded-xl bg-secondary/50 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none" />
          <p className="text-xs text-muted-foreground">Your post goes live at this time (up to 30 days ahead). Until then only you can see it.</p>
          {value.scheduleAt && <button type="button" onClick={() => set({ scheduleAt: "" })} className="text-xs font-semibold text-primary">Post now instead</button>}
        </div>
      )}
      {row("advanced", Settings2, "Advanced settings", [value.hideLikes && "Likes hidden", value.commentsOff && "Comments off"].filter(Boolean).join(" · "))}
      {open === "advanced" && (
        <div className="space-y-3 px-4 pb-3">
          <label className="flex items-center justify-between gap-3 text-sm text-foreground">
            <span>Hide like count<span className="block text-xs text-muted-foreground">Only you will see the number of likes.</span></span>
            <Switch checked={value.hideLikes} onCheckedChange={(v) => set({ hideLikes: v })} aria-label="Hide like count" />
          </label>
          <label className="flex items-center justify-between gap-3 text-sm text-foreground">
            <span>Sensitive content label<span className="block text-xs text-muted-foreground">{SENSITIVITY_LABELS[value.sensitivity].desc}. People who chose to see less sensitive content won't be shown this in Explore.</span></span>
            <select value={value.sensitivity} onChange={(e) => set({ sensitivity: Number(e.target.value) as Sensitivity })} aria-label="Sensitive content label" className="rounded-lg bg-secondary/60 px-2 py-1 text-sm">
              {SENSITIVITY_LABELS.map(l => <option key={l.value} value={l.value}>{l.label}</option>)}
            </select>
          </label>
          <label className="flex items-center justify-between gap-3 text-sm text-foreground">
            <span>Turn off commenting<span className="block text-xs text-muted-foreground">You can change this later from the post's ⋯ menu.</span></span>
            <Switch checked={value.commentsOff} onCheckedChange={(v) => set({ commentsOff: v })} aria-label="Turn off commenting" />
          </label>
        </div>
      )}
    </div>
  );
};

export default ComposerExtras;
