import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AtSign, Link2, Loader2, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { openLink } from "@/utils/openLink";

export type ProfileLink = { title?: string; url: string };
export const MAX_LINKS = 5;
/** A linked Primegram profile is stored as an ordinary https link to it, so it also works when shared outside the app. */
const SITE = "https://primegramx.co.ke";
export const profileLink = (userId: string, username: string): ProfileLink => ({ url: `${SITE}/profile/${userId}`, title: `@${username}` });
const inAppPath = (u: string) => { const m = /^https:\/\/(?:www\.)?primegramx\.co\.ke(\/profile\/[0-9a-f-]{36})\/?$/i.exec(u); return m ? m[1] : null; };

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
  const navigate = useNavigate();
  if (!links.length) return null;
  const shown = all ? links : links.slice(0, 1);
  return (
    <div className={`mt-1.5 space-y-0.5 text-sm ${className}`}>
      {shown.map((l) => (
        <button key={l.url} type="button" onClick={() => { const p = inAppPath(l.url); if (p) navigate(p); else void openLink(l.url); }} className="flex max-w-full items-center gap-1.5 font-semibold text-sky-400 hover:underline">
          {inAppPath(l.url) ? <AtSign className="h-3.5 w-3.5 shrink-0" /> : <Link2 className="h-3.5 w-3.5 shrink-0 -rotate-45" />}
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
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => onChange([...links, { url: "", title: "" }])} className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-dashed border-border py-2.5 text-sm font-semibold text-primary">
            <Plus className="h-4 w-4" />Add link
          </button>
          <ProfilePicker onPick={(l) => { if (links.some((x) => x.url === l.url)) return; onChange([...links, l]); }} />
        </div>
      )}
    </div>
  );
};

/** Search a Primegram account and link it on your profile. */
const ProfilePicker = ({ onPick }: { onPick: (l: ProfileLink) => void }) => {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ user_id: string; username: string | null; display_name: string | null; avatar_url: string | null }[]>([]);
  useEffect(() => {
    const term = q.trim().replace(/^@/, "");
    if (!open || term.length < 2) { setHits([]); return; }
    const t = window.setTimeout(() => {
      void supabase.from("profiles").select("user_id, username, display_name, avatar_url").ilike("username", `${term.replace(/[%_]/g, "")}%`).not("username", "is", null).limit(8).then(({ data }) => setHits(data ?? []));
    }, 250);
    return () => window.clearTimeout(t);
  }, [q, open]);
  if (!open) return (
    <button type="button" onClick={() => setOpen(true)} className="flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-dashed border-border py-2.5 text-sm font-semibold text-primary">
      <AtSign className="h-4 w-4" />Link a profile
    </button>
  );
  return (
    <div className="w-full basis-full rounded-2xl bg-secondary/50 p-2">
      <div className="flex gap-2">
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search @username" aria-label="Search a profile to link" className="min-w-0 flex-1 rounded-xl bg-background/60 px-3 py-2 text-sm text-foreground outline-none" />
        <button type="button" onClick={() => { setOpen(false); setQ(""); }} aria-label="Cancel" className="rounded-full p-1.5 text-muted-foreground"><X className="h-4 w-4" /></button>
      </div>
      {hits.map((h) => (
        <button key={h.user_id} type="button" onClick={() => { onPick(profileLink(h.user_id, h.username || "user")); setOpen(false); setQ(""); }} className="mt-1 flex w-full items-center gap-2 rounded-xl p-1.5 text-left hover:bg-background/60">
          <span className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-full bg-secondary text-xs font-bold">{h.avatar_url ? <img src={h.avatar_url} alt="" className="h-full w-full object-cover" /> : (h.username || "U")[0].toUpperCase()}</span>
          <span className="min-w-0"><span className="block truncate text-sm font-semibold">@{h.username}</span><span className="block truncate text-xs text-muted-foreground">{h.display_name}</span></span>
        </button>
      ))}
    </div>
  );
};

/** Your profile › Add link: edit and save your links without going to Settings. */
export const ProfileLinksSheet = ({ open, onOpenChange, userId, initial, onSaved }: { open: boolean; onOpenChange: (o: boolean) => void; userId: string; initial: ProfileLink[]; onSaved: (l: ProfileLink[]) => void }) => {
  const [links, setLinks] = useState<ProfileLink[]>(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setLinks(initial.length ? initial : [{ url: "", title: "" }]); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const good = cleanLinks(links);
    if (good.length < links.filter((l) => l.url.trim()).length) { toast.error("One of your links isn't a valid web address"); return; }
    setSaving(true);
    const { error } = await supabase.from("profiles").update({ links: good } as never).eq("user_id", userId);
    setSaving(false);
    if (error) { toast.error("Couldn't save your links"); return; }
    onSaved(good); onOpenChange(false); toast.success("Links saved");
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[85vh] overflow-y-auto rounded-t-3xl pb-[max(1rem,env(safe-area-inset-bottom))]">
        <SheetHeader><SheetTitle>Links</SheetTitle></SheetHeader>
        <p className="mb-3 mt-1 text-xs text-muted-foreground">Add up to {MAX_LINKS} websites or Primegram profiles. They show under your bio.</p>
        <ProfileLinksEditor links={links} onChange={setLinks} />
        <Button className="mt-4 w-full" onClick={() => void save()} disabled={saving}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Save"}</Button>
      </SheetContent>
    </Sheet>
  );
};
