import { useState } from "react";
import { Link2, Plus, X } from "lucide-react";
import { openLink } from "@/utils/openLink";

export type ProfileLink = { title?: string; url: string };
export const MAX_LINKS = 5;

const host = (u: string) => u.replace(/^https:\/\/(www\.)?/, "").replace(/\/$/, "");
/** Keeps only well-formed https links (the database refuses anything else). */
export const cleanLinks = (links: ProfileLink[]): ProfileLink[] =>
  links
    .map((l) => ({ title: (l.title ?? "").trim().slice(0, 40), url: l.url.trim().replace(/^http:\/\//i, "https://") }))
    // other schemes (javascript:, mailto:, data: …) are never links here
    .filter((l) => !/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(l.url) || /^https:\/\//i.test(l.url))
    .map((l) => ({ ...l, url: /^https:\/\//i.test(l.url) ? l.url : l.url ? `https://${l.url}` : "" }))
    .filter((l) => /^https:\/\/\S{3,}$/.test(l.url) && l.url.length <= 300)
    .slice(0, MAX_LINKS)
    .map((l) => (l.title ? l : { url: l.url }));

export const asLinks = (v: unknown): ProfileLink[] => (Array.isArray(v) ? v.filter((l): l is ProfileLink => !!l && typeof l === "object" && typeof (l as ProfileLink).url === "string") : []);

/** Links under the bio, like Instagram: the first one shows, the rest open with "and N more". */
export const ProfileLinksView = ({ links, className = "" }: { links: ProfileLink[]; className?: string }) => {
  const [all, setAll] = useState(false);
  if (!links.length) return null;
  const shown = all ? links : links.slice(0, 1);
  return (
    <div className={`mt-1.5 space-y-0.5 text-sm ${className}`}>
      {shown.map((l) => (
        <button key={l.url} type="button" onClick={() => void openLink(l.url)} className="flex max-w-full items-center gap-1.5 font-semibold text-sky-400 hover:underline">
          <Link2 className="h-3.5 w-3.5 shrink-0 -rotate-45" />
          <span className="truncate">{l.title || host(l.url)}</span>
        </button>
      ))}
      {!all && links.length > 1 && (
        <button type="button" onClick={() => setAll(true)} className="text-xs font-semibold text-sky-400/90">and {links.length - 1} more</button>
      )}
    </div>
  );
};

/** Edit profile › Links: up to five titled links. */
export const ProfileLinksEditor = ({ links, onChange }: { links: ProfileLink[]; onChange: (l: ProfileLink[]) => void }) => {
  const set = (i: number, p: Partial<ProfileLink>) => onChange(links.map((l, j) => (j === i ? { ...l, ...p } : l)));
  return (
    <div className="space-y-2">
      {links.map((l, i) => (
        <div key={i} className="flex items-start gap-2 rounded-2xl bg-secondary/50 p-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            <input value={l.url} onChange={(e) => set(i, { url: e.target.value.slice(0, 300) })} placeholder="https://your-site.com" inputMode="url" aria-label={`Link ${i + 1} URL`}
              className="w-full rounded-xl bg-background/60 px-3 py-2 text-sm text-foreground outline-none" />
            <input value={l.title ?? ""} onChange={(e) => set(i, { title: e.target.value.slice(0, 40) })} placeholder="Title (optional)" aria-label={`Link ${i + 1} title`}
              className="w-full rounded-xl bg-background/60 px-3 py-2 text-sm text-foreground outline-none" />
          </div>
          <button type="button" onClick={() => onChange(links.filter((_, j) => j !== i))} aria-label={`Remove link ${i + 1}`} className="mt-1 rounded-full p-1.5 text-muted-foreground hover:bg-background/60"><X className="h-4 w-4" /></button>
        </div>
      ))}
      {links.length < MAX_LINKS && (
        <button type="button" onClick={() => onChange([...links, { url: "", title: "" }])} className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-border py-2.5 text-sm font-semibold text-primary">
          <Plus className="h-4 w-4" />Add link
        </button>
      )}
    </div>
  );
};
