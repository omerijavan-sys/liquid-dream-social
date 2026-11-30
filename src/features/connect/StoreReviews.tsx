/** Prime Store reviews for an admin to keep, hide or delete. Reported ones come first. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { loadReviews, moderateReview, type ReviewAction, type StoreReview } from "./auroraStats";

const APP_NAMES: Record<string, string> = {
  store: "Prime Store", primegram: "Primegram X", launcher: "Aurora Launcher", studio: "Aurora Studio", motion: "Aurora Motion", chase: "Aurora Chase",
  vibe: "Vibe Check", aura: "Aurora Aura", crush: "Aurora Crush", football: "Aurora Football", future: "Aurora Future Me",
};

const status = (r: StoreReview) => {
  const reports = r.reports === 1 ? "1 report" : `${r.reports} reports`;
  if (r.hiddenBy === "owner") return "Hidden by an admin";
  if (r.hiddenBy === "reports") return `Hidden after ${reports}`;
  if (r.attention) return `Public, ${reports}`;
  return r.approved ? "Public, kept by an admin" : "Public";
};

const Review = ({ review, busy, act }: { review: StoreReview; busy: boolean; act: (action: ReviewAction) => void }) => {
  const [sure, setSure] = useState(false);
  const app = APP_NAMES[review.app] ?? review.app;
  const who = review.name || "Aurora user";
  return (
    <li className={`space-y-2 rounded-xl border p-3 ${review.attention ? "border-destructive/60" : "border-border/50"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-semibold">{app}</p>
        <time className="shrink-0 text-[11px] text-muted-foreground" dateTime={review.when}>
          {new Date(review.when).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
        </time>
      </div>
      <p className="text-xs">
        <span aria-label={`${review.stars} out of 5 stars`} className="mr-2 text-amber-500">{"★".repeat(review.stars)}{"☆".repeat(5 - review.stars)}</span>
        {who}
      </p>
      {review.body && <p className="whitespace-pre-wrap break-words text-sm">{review.body}</p>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-xs ${review.attention ? "font-semibold text-destructive" : "text-muted-foreground"}`}>{status(review)}</p>
        <div className="flex gap-2">
          {(review.hiddenBy || review.attention) && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => act("show")}>{review.hiddenBy ? "Show again" : "Keep"}</Button>
          )}
          {review.hiddenBy !== "owner" && <Button size="sm" variant="outline" disabled={busy} onClick={() => act("hide")}>Hide</Button>}
          <Button size="sm" variant={sure ? "destructive" : "ghost"} disabled={busy} onBlur={() => setSure(false)}
            onClick={() => { if (sure) act("delete"); setSure(!sure); }}>
            {sure ? "Tap again to delete" : "Delete"}
          </Button>
        </div>
      </div>
    </li>
  );
};

const StoreReviews = ({ glass, load = loadReviews, moderate = moderateReview }: { glass: string; load?: typeof loadReviews; moderate?: typeof moderateReview }) => {
  const client = useQueryClient();
  const key = ["admin", "aurora-reviews"];
  const { data, error, isLoading, refetch } = useQuery({ queryKey: key, queryFn: load, retry: false, staleTime: 30_000 });
  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: ReviewAction }) => moderate(id, action),
    // Reload even after a failure: the review may have gone in the meantime.
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const waiting = data?.filter((r) => r.attention).length ?? 0;

  return (
    <section aria-labelledby="store-reviews-title">
      <Card className={glass}>
        <CardContent className="space-y-3 p-4">
          <div>
            <h3 id="store-reviews-title" className="text-sm font-semibold">Prime Store reviews</h3>
            {data && data.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {waiting ? `${waiting} reported and waiting for you. ` : "Nothing reported is waiting. "}The newest 100 are listed.
              </p>
            )}
          </div>
          {change.error && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>}
          {isLoading && <p className="text-sm text-muted-foreground">Loading reviews…</p>}
          {!isLoading && (error || !data) && (
            <div className="space-y-2">
              <p className="text-sm">{error instanceof Error ? error.message : "Couldn't load the reviews."}</p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
            </div>
          )}
          {data && data.length === 0 && <p className="text-sm text-muted-foreground">No reviews yet. They appear here as people write them in Prime Store.</p>}
          {data && data.length > 0 && (
            <ul className="space-y-2">
              {data.map((r) => <Review key={r.id} review={r} busy={change.isPending} act={(action) => change.mutate({ id: r.id, action })} />)}
            </ul>
          )}
        </CardContent>
      </Card>
    </section>
  );
};

export default StoreReviews;
