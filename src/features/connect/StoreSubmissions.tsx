/** Apps that Prime Store developers sent in. Waiting ones come first. Approving one tells the developer; listing it in Prime Store is done by hand. */
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { loadSubmissions, reviewSubmission, submissionDownload, type StoreSubmission } from "./storeSubmissions";

const STATUS = { pending: "Waiting for you", approved: "Approved", rejected: "Not approved" } as const;
const size = (bytes: number | null) => (bytes == null ? "" : bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const Item = ({ item, busy, decide, download }: { item: StoreSubmission; busy: boolean; decide: (status: "approved" | "rejected", note: string) => void; download: () => void }) => {
  const [note, setNote] = useState("");
  const waiting = item.status === "pending";
  return (
    <li className={`space-y-2 rounded-xl border p-3 ${waiting ? "border-amber-500/60" : "border-border/50"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="min-w-0 truncate text-sm font-semibold">{item.app_name} <span className="font-normal text-muted-foreground">{item.version}</span></p>
        <time className="shrink-0 text-[11px] text-muted-foreground" dateTime={item.updated_at}>
          {new Date(item.updated_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
        </time>
      </div>
      <p className="break-words text-xs text-muted-foreground">
        By {item.developer_name ?? "an unknown developer"}
        {item.contact_email && <>{", "}<a className="underline underline-offset-4" href={`mailto:${item.contact_email}`}>{item.contact_email}</a></>}
        {` · ${item.category}`}{item.file_bytes ? ` · ${size(item.file_bytes)}` : ""}{item.package_name ? ` · ${item.package_name}` : ""}
      </p>
      <p className="break-words text-sm font-medium">{item.summary}</p>
      <p className="whitespace-pre-wrap break-words text-sm">{item.about}</p>
      <p className="whitespace-pre-wrap break-words text-xs"><span className="font-semibold">Data collected:</span> {item.data_note}</p>
      {/^https:\/\//.test(item.privacy_url) && (
        <a className="block break-all text-xs underline underline-offset-4" href={item.privacy_url} target="_blank" rel="noopener noreferrer nofollow">{item.privacy_url}</a>
      )}
      {item.claimed_sha256 && <p className="break-all font-mono text-[11px] text-muted-foreground">sha256 the developer's browser computed: {item.claimed_sha256}</p>}
      <p className={`text-xs ${waiting ? "font-semibold text-amber-500" : "text-muted-foreground"}`}>
        {STATUS[item.status]}{item.review_note ? `. Your note: ${item.review_note}` : ""}
      </p>
      <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} aria-label={`Note about ${item.app_name}`} placeholder="Note to the developer (optional)" />
      <div className="flex flex-wrap justify-end gap-2">
        <Button size="sm" variant="ghost" disabled={busy} onClick={download}>Download APK</Button>
        {item.status !== "rejected" && <Button size="sm" variant="outline" disabled={busy} onClick={() => decide("rejected", note)}>{waiting ? "Reject" : "Withdraw approval"}</Button>}
        {item.status !== "approved" && <Button size="sm" disabled={busy} onClick={() => decide("approved", note)}>Approve</Button>}
      </div>
    </li>
  );
};

const StoreSubmissions = ({ glass, load = loadSubmissions, review = reviewSubmission, link = submissionDownload, open = (url: string) => window.open(url, "_blank", "noopener,noreferrer") }:
  { glass: string; load?: typeof loadSubmissions; review?: typeof reviewSubmission; link?: typeof submissionDownload; open?: (url: string) => void }) => {
  const client = useQueryClient();
  const key = ["admin", "store-submissions"];
  const { data, error, isLoading, refetch } = useQuery({ queryKey: key, queryFn: load, retry: false, staleTime: 30_000 });
  const change = useMutation({
    mutationFn: ({ item, status, note }: { item: StoreSubmission; status: "approved" | "rejected"; note: string }) => review(item, status, note),
    // Reload even after a failure: the app may have changed in the meantime.
    onSettled: () => client.invalidateQueries({ queryKey: key }),
  });
  const get = useMutation({ mutationFn: async (item: StoreSubmission) => open(await link(item)) });
  const waiting = data?.filter((d) => d.status === "pending").length ?? 0;

  return (
    <section aria-labelledby="store-submissions-title">
      <Card className={glass}>
        <CardContent className="space-y-3 p-4">
          <div>
            <h3 id="store-submissions-title" className="text-sm font-semibold">Apps sent to Prime Store</h3>
            {data && data.length > 0 && <p className="text-xs text-muted-foreground">{waiting ? `${waiting} waiting for you.` : "Nothing is waiting."}</p>}
          </div>
          {(change.error || get.error) && <p role="alert" className="text-sm text-destructive">{(change.error || get.error)?.message}</p>}
          {isLoading && <p className="text-sm text-muted-foreground">Loading apps…</p>}
          {!isLoading && (error || !data) && (
            <div className="space-y-2">
              <p className="text-sm">{error instanceof Error ? error.message : "Couldn't load the apps."}</p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
            </div>
          )}
          {data && data.length === 0 && <p className="text-sm text-muted-foreground">No app has been sent in yet. Approved developers send apps from Prime Store.</p>}
          {data && data.length > 0 && (
            <ul className="space-y-2">
              {/* keyed by version, so a note typed for an old version is not sent with a new one */}
              {data.map((d) => <Item key={`${d.id}${d.updated_at}`} item={d} busy={change.isPending || get.isPending} decide={(status, note) => change.mutate({ item: d, status, note })} download={() => get.mutate(d)} />)}
            </ul>
          )}
        </CardContent>
      </Card>
    </section>
  );
};

export default StoreSubmissions;
