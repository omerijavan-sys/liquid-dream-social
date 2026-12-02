/** Admin console tab: visitors, downloads and users of the other Aurora apps, and their Prime Store reviews. */
import { useQuery } from "@tanstack/react-query";
import { ExternalLink, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { openLink } from "@/utils/openLink";
import { loadAppsReport, type AppStat } from "./auroraStats";
import StoreReviews from "./StoreReviews";
import StoreDevelopers from "./StoreDevelopers";
import StoreSubmissions from "./StoreSubmissions";

const number = (n: number) => n.toLocaleString();
const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

const Figure = ({ label, value }: { label: string; value: number }) => (
  <div className="min-w-0">
    <p className="text-lg font-bold tabular-nums">{number(value)}</p>
    <p className="text-[11px] leading-tight text-muted-foreground">{label}</p>
  </div>
);

/** Visitors per day, one bar a day. */
const Days = ({ daily }: { daily: AppStat["daily"] }) => {
  const most = Math.max(1, ...daily.map((d) => d.visitors));
  return (
    <figure>
      <div className="flex h-12 items-end gap-[3px]" role="img" aria-label={`Visitors per day: ${daily.map((d) => `${shortDay(d.day)} ${d.visitors}`).join(", ")}`}>
        {daily.map((d) => (
          <div key={d.day} title={`${shortDay(d.day)}: ${number(d.visitors)}`} className="flex-1 rounded-t bg-primary/70" style={{ height: d.visitors ? `${Math.max(8, (d.visitors / most) * 100)}%` : "2px" }} />
        ))}
      </div>
      {daily.length > 1 && (
        <figcaption className="mt-1 flex justify-between text-[10px] text-muted-foreground">
          <span>{shortDay(daily[0].day)}</span>
          <span>Most in a day: {number(most === 1 && !daily.some((d) => d.visitors) ? 0 : most)}</span>
          <span>{shortDay(daily[daily.length - 1].day)}</span>
        </figcaption>
      )}
    </figure>
  );
};

const Numbers = ({ glass, load }: { glass: string; load: typeof loadAppsReport }) => {
  const { data, error, isLoading, isFetching, refetch } = useQuery({ queryKey: ["admin", "aurora-apps"], queryFn: load, retry: false, staleTime: 60_000 });

  if (isLoading) return <p className="text-sm text-muted-foreground">Loading the apps…</p>;
  if (error || !data) {
    return (
      <Card className={glass}><CardContent className="space-y-3 p-4">
        <p className="text-sm">{error instanceof Error ? error.message : "Couldn't load the numbers."}</p>
        <Button size="sm" variant="outline" onClick={() => void refetch()}>Try again</Button>
      </CardContent></Card>
    );
  }

  const total = (pick: (a: AppStat) => number) => data.apps.reduce((sum, a) => sum + pick(a), 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {data.countingSince ? `Visitors and downloads counted since ${shortDay(data.countingSince)}.` : "Visitor counting hasn't recorded anything yet."}
        </p>
        <Button size="sm" variant="ghost" onClick={() => void refetch()} disabled={isFetching}><RefreshCw className={`mr-1 h-3.5 w-3.5 ${isFetching ? "animate-spin" : ""}`} />Refresh</Button>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {([
          ["Visitors today", total((a) => a.visitors?.today ?? 0)],
          ["Visitors, 7 days", total((a) => a.visitors?.week ?? 0)],
          ["Visitors, 30 days", total((a) => a.visitors?.month ?? 0)],
          ["Downloads, 30 days", total((a) => a.downloads?.month ?? 0)],
        ] as const).map(([label, value]) => (
          <Card key={label} className={glass}><CardContent className="p-3"><Figure label={label} value={value} /></CardContent></Card>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {data.apps.map((app) => (
          <Card key={app.id} className={glass}>
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm">{app.name}</CardTitle>
              {app.url && <button onClick={() => void openLink(app.url!)} aria-label={`Open ${app.name}`} className="text-muted-foreground"><ExternalLink className="h-4 w-4" /></button>}
            </CardHeader>
            <CardContent className="space-y-3">
              {app.visitors && (
                <>
                  <div className="grid grid-cols-3 gap-2">
                    <Figure label="Visitors today" value={app.visitors.today} />
                    <Figure label="7 days" value={app.visitors.week} />
                    <Figure label="30 days" value={app.visitors.month} />
                  </div>
                  <Days daily={app.daily} />
                </>
              )}
              {app.downloads && (
                <div className="grid grid-cols-3 gap-2 border-t border-border/50 pt-2">
                  <Figure label="Downloads, 7 days" value={app.downloads.week} />
                  <Figure label="30 days" value={app.downloads.month} />
                  <Figure label="All counted" value={app.downloads.total} />
                </div>
              )}
              {app.facts.length > 0 && (
                <dl className="space-y-1 border-t border-border/50 pt-2">
                  {app.facts.map((f) => (
                    <div key={f.label} className="flex justify-between gap-3 text-xs"><dt className="text-muted-foreground">{f.label}</dt><dd className="font-semibold tabular-nums">{number(f.value)}</dd></div>
                  ))}
                </dl>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">A visitor is one browser or app counted once a day. A download is a tap on an Android download button, counted once a day, not an install.</p>
    </div>
  );
};

/** Developers and reviews load on their own, so each part still works if another cannot. */
const AuroraAppsPanel = ({ glass, load = loadAppsReport }: { glass: string; load?: typeof loadAppsReport }) => (
  <div className="space-y-6">
    <Numbers glass={glass} load={load} />
    <StoreDevelopers glass={glass} />
    <StoreSubmissions glass={glass} />
    <StoreReviews glass={glass} />
  </div>
);

export default AuroraAppsPanel;
