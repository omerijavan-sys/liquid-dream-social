/** People who registered as Prime Store developers with their Primegram account. Waiting ones come first. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { loadDevelopers, reviewDeveloper, type StoreDeveloper } from "./storeDevelopers";

const STATUS = { pending: "Waiting for you", approved: "Approved", rejected: "Not approved" } as const;

const Developer = ({ developer, busy, decide }: { developer: StoreDeveloper; busy: boolean; decide: (status: "approved" | "rejected", note: string) => void }) => {
  const [note, setNote] = useState("");
  const waiting = developer.status === "pending";
  return (
    <li className={`space-y-2 rounded-xl border p-3 ${waiting ? "border-amber-500/60" : "border-border/50"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-semibold">{developer.developer_name}</p>
        <time className="shrink-0 text-[11px] text-muted-foreground" dateTime={developer.updated_at}>
          {new Date(developer.updated_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
        </time>
      </div>
      <p className="break-words text-xs text-muted-foreground">
        {developer.username ? <a className="underline underline-offset-4" href={`/profile/${developer.user_id}`}>@{developer.username}</a> : "Account without a username"}
        {", "}
        <a className="underline underline-offset-4" href={`mailto:${developer.contact_email}`}>{developer.contact_email}</a>
      </p>
      {developer.website && /^https:\/\//.test(developer.website) && (
        <a className="block break-all text-xs underline underline-offset-4" href={developer.website} target="_blank" rel="noopener noreferrer nofollow">{developer.website}</a>
      )}
      <p className="whitespace-pre-wrap break-words text-sm">{developer.about}</p>
      <p className={`text-xs ${waiting ? "font-semibold text-amber-500" : "text-muted-foreground"}`}>
        {STATUS[developer.status]}{developer.review_note ? `. Your note: ${developer.review_note}` : ""}
      </p>
      <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label={`Note to ${developer.developer_name}`} placeholder="Note to them (optional)" />
      <div className="flex justify-end gap-2">
        {developer.status !== "rejected" && <Button size="sm" variant="outline" disabled={busy} onClick={() => decide("rejected", note)}>{waiting ? "Reject" : "Withdraw approval"}</Button>}
        {developer.status !== "approved" && <Button size="sm" disabled={busy} onClick={() => decide("approved", note)}>Approve</Button>}
      </div>
    </li>
  );
};

const StoreDevelopers = ({ glass, load = loadDevelopers, review = reviewDeveloper }: { glass: string; load?: typeof loadDevelopers; review?: typeof reviewDeveloper }) => {
  const client = useQueryClient();
  const key = ["admin", "store-developers"];
  const { data, error, isLoading, refetch } = useQuery({ queryKey: key, queryFn: load, retry: false, staleTime: 30_000 });
  const change = useMutation({
    mutationFn: ({ developer, status, note }: { developer: StoreDeveloper; status: "approved" | "rejected"; note: string }) => review(developer, status, note),
    // Reload even after a failure: the registration may have changed in the meantime.
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const waiting = data?.filter((d) => d.status === "pending").length ?? 0;

  return (
    <section aria-labelledby="store-developers-title">
      <Card className={glass}>
        <CardContent className="space-y-3 p-4">
          <div>
            <h3 id="store-developers-title" className="text-sm font-semibold">Prime Store developers</h3>
            {data && data.length > 0 && <p className="text-xs text-muted-foreground">{waiting ? `${waiting} waiting for you.` : "Nobody is waiting."}</p>}
          </div>
          {change.error && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>}
          {isLoading && <p className="text-sm text-muted-foreground">Loading developers…</p>}
          {!isLoading && (error || !data) && (
            <div className="space-y-2">
              <p className="text-sm">{error instanceof Error ? error.message : "Couldn't load the developers."}</p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
            </div>
          )}
          {data && data.length === 0 && <p className="text-sm text-muted-foreground">Nobody has registered yet. People sign in to Prime Store with Primegram and register there.</p>}
          {data && data.length > 0 && (
            <ul className="space-y-2">
              {/* keyed by version, so a note typed for an old version is not sent with a new one */}
              {data.map((d) => <Developer key={`${d.user_id}${d.updated_at}`} developer={d} busy={change.isPending} decide={(status, note) => change.mutate({ developer: d, status, note })} />)}
            </ul>
          )}
        </CardContent>
      </Card>
    </section>
  );
};

export default StoreDevelopers;
