import { useEffect, useState } from "react";
import { AtSign, ChevronDown, Type, X } from "lucide-react";
import { personName, searchPeople, type Person } from "@/lib/people";

type Thumb = { id: string; url: string; kind: "image" | "video"; css: string };

/** Tag people and write alt text (one description per photo or video) on the full editor's last step. */
const TagAltSection = ({ me, tags, onTags, items, alts, onAlt }: {
  me?: string; tags: Person[]; onTags: (t: Person[]) => void;
  items: Thumb[]; alts: Record<string, string>; onAlt: (id: string, text: string) => void;
}) => {
  const [open, setOpen] = useState<null | "tags" | "alt">(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);

  useEffect(() => {
    if (open !== "tags" || !query.trim()) { setResults([]); return; }
    const t = window.setTimeout(() => void searchPeople(query, 10).then((r) => setResults(r.filter((p) => p.user_id !== me && !tags.some((x) => x.user_id === p.user_id)))), 250);
    return () => window.clearTimeout(t);
  }, [query, open, me, tags]);
  useEffect(() => { setQuery(""); }, [open]);

  const altCount = items.filter((x) => alts[x.id]?.trim()).length;
  const row = (key: "tags" | "alt", Icon: typeof AtSign, label: string, summary: string) => (
    <button type="button" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key} className="flex w-full items-center gap-3 px-4 py-3 text-left">
      <Icon className="h-4 w-4 text-muted-foreground" />
      <span className="flex-1 text-sm">{label}</span>
      {summary && <span className="max-w-[45%] truncate text-xs text-muted-foreground">{summary}</span>}
      <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open === key ? "rotate-180" : ""}`} />
    </button>
  );

  return (
    <div className="divide-y divide-white/10 overflow-hidden rounded-2xl bg-secondary/60">
      {row("tags", AtSign, "Tag people", tags.map((t) => personName(t)).join(", "))}
      {open === "tags" && (
        <div className="space-y-2 px-4 pb-3">
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => (
              <span key={t.user_id} className="flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs text-primary">
                {personName(t)}
                <button type="button" aria-label={`Untag ${personName(t)}`} onClick={() => onTags(tags.filter((x) => x.user_id !== t.user_id))}><X className="h-3 w-3" /></button>
              </span>
            ))}
          </div>
          {tags.length < 20 && (
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search for a person" aria-label="Search people to tag"
              className="w-full rounded-xl bg-background/60 px-3 py-2 text-sm outline-none" />
          )}
          {results.map((p) => (
            <button key={p.user_id} type="button" onClick={() => { onTags([...tags, p]); setQuery(""); }}
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-secondary">
              {p.avatar_url ? <img src={p.avatar_url} alt="" className="h-7 w-7 rounded-full object-cover" /> : <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-xs">{personName(p)[0]}</span>}
              <span className="min-w-0 flex-1 truncate">{p.username || p.display_name}</span>
            </button>
          ))}
        </div>
      )}
      {row("alt", Type, "Alt text", altCount ? `${altCount} of ${items.length} added` : "")}
      {open === "alt" && (
        <div className="space-y-2.5 px-4 pb-3">
          <p className="text-[11px] text-muted-foreground">Describe each photo or video for people who are blind or have low vision. Screen readers read it out.</p>
          {items.map((x, n) => (
            <div key={x.id} className="flex gap-2">
              <div className="h-14 w-12 shrink-0 overflow-hidden rounded-lg bg-black">
                {x.kind === "image" ? <img src={x.url} alt="" className="h-full w-full object-cover" style={{ filter: x.css }} /> : <video src={x.url} className="h-full w-full object-cover" muted preload="metadata" />}
              </div>
              <textarea value={alts[x.id] ?? ""} onChange={(e) => onAlt(x.id, e.target.value.slice(0, 1000))} rows={2}
                placeholder={items.length > 1 ? `Describe item ${n + 1}` : "Describe your photo or video"} aria-label={`Alt text for item ${n + 1}`}
                className="min-w-0 flex-1 resize-none rounded-xl bg-background/60 px-3 py-2 text-sm outline-none" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
export default TagAltSection;
