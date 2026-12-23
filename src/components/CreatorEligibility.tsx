import { useCallback, useEffect, useState } from "react";
import { Check, Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

type Count = { have: number; need: number };
export type CreatorEligibility = {
  followers: Count;
  account_days: Count;
  posts: Count;
  verified_contact: boolean;
  adult: boolean;
  not_banned: boolean;
  eligible: boolean;
};

export type EligibilityRow = { key: string; label: string; detail: string; ok: boolean; progress: number };

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
const ratio = (c: Count) => (c.need > 0 ? Math.min(1, Math.max(0, c.have / c.need)) : 1);

/** Turns the server's answer into the lines the creator screens show, in a fixed order. */
export const eligibilityRows = (e: CreatorEligibility): EligibilityRow[] => [
  { key: "followers", label: "500 followers", detail: `${e.followers.have.toLocaleString()} of ${e.followers.need.toLocaleString()}`, ok: e.followers.have >= e.followers.need, progress: ratio(e.followers) },
  { key: "account_days", label: "Account 30 days old", detail: e.account_days.have >= e.account_days.need ? plural(e.account_days.have, "day", "days") : `${plural(e.account_days.need - e.account_days.have, "day", "days")} to go`, ok: e.account_days.have >= e.account_days.need, progress: ratio(e.account_days) },
  { key: "posts", label: "10 posts or reels", detail: `${e.posts.have.toLocaleString()} of ${e.posts.need}`, ok: e.posts.have >= e.posts.need, progress: ratio(e.posts) },
  { key: "verified_contact", label: "Verified email or phone", detail: e.verified_contact ? "Done" : "Verify one in Settings > Verification", ok: e.verified_contact, progress: e.verified_contact ? 1 : 0 },
  { key: "adult", label: "18 or older", detail: e.adult ? "Done" : "Needs a date of birth showing 18+", ok: e.adult, progress: e.adult ? 1 : 0 },
  { key: "not_banned", label: "No active ban", detail: e.not_banned ? "Done" : "Your account has a ban", ok: e.not_banned, progress: e.not_banned ? 1 : 0 },
];

/** The signed-in person's progress toward offering subscriptions. `null` while loading or if it couldn't load. */
export const useCreatorEligibility = (enabled = true) => {
  const [data, setData] = useState<CreatorEligibility | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    setLoading(true);
    const { data: res, error } = await supabase.rpc("creator_eligibility" as never);
    setLoading(false);
    setData(error || !res ? null : (res as unknown as CreatorEligibility));
  }, []);
  useEffect(() => { if (enabled) void reload(); }, [enabled, reload]);
  return { data, loading, reload };
};

/** Checklist with a bar per requirement, shown before someone can turn subscriptions on. */
export const CreatorEligibilityList = ({ data, loading }: { data: CreatorEligibility | null; loading?: boolean }) => {
  if (loading && !data) return <p className="text-sm text-muted-foreground">Checking your account...</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Couldn't check your account right now. Try again in a moment.</p>;
  const rows = eligibilityRows(data);
  const done = rows.filter(r => r.ok).length;
  return (
    <section className="liquid-glass rounded-2xl p-4 relative z-10" aria-label="Requirements to offer subscriptions">
      <h3 className="font-semibold text-foreground">
        {data.eligible ? "You can offer subscriptions" : `To offer subscriptions (${done} of ${rows.length} done)`}
      </h3>
      <ul className="mt-3 space-y-3">
        {rows.map(r => (
          <li key={r.key} data-testid={`elig-${r.key}`} data-ok={r.ok ? "true" : "false"}>
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="flex items-center gap-2 text-foreground">
                {r.ok ? <Check className="h-4 w-4 text-green-400" /> : <Lock className="h-4 w-4 text-muted-foreground" />}
                {r.label}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{r.detail}</span>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-secondary/60">
              <div className={`h-full rounded-full ${r.ok ? "bg-green-400" : "bg-primary"}`} style={{ width: `${Math.round(r.progress * 100)}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
};
