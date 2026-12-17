import { useEffect, useMemo, useState } from "react";
import { trackEvent } from "@/utils/telemetry";
import { ArrowLeft, CalendarClock, Eye, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { toast } from "sonner";
import { useFlag } from "@/features/measure/flags";
import { useAuth } from "@/contexts/AuthContext";
import { RANGES, groupByDay, loadInsights, loadScheduled, peakHours, peakLabel, percent, type Insights, type Scheduled } from "./insights";

const tip = { background: "#09090B", border: "1px solid rgba(255,255,255,.1)", borderRadius: 8, fontSize: 12 };
const card = "rounded-2xl border border-border/40 bg-card/40 p-4";

const InsightsPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [days, setDays] = useState<number>(30);
  const [data, setData] = useState<Insights | null>(null);
  const [scheduled, setScheduled] = useState<Scheduled[] | null>(null);

  useEffect(() => {
    setData(null);
    let dead = false;
    void loadInsights(days).then(d => { if (!dead) setData(d); }).catch(e => { if (!dead) toast.error(e instanceof Error ? e.message : "Couldn't load insights"); });
    return () => { dead = true; };
  }, [days]);
  useEffect(() => { if (user) void loadScheduled(user.id).then(setScheduled).catch(() => setScheduled([])); }, [user]);

  const peaks = useMemo(() => peakHours(data?.hours ?? []), [data]);
  const hourBars = useMemo(() => (data?.hours ?? []).map((v, h) => ({ h: `${h}:00`, v, top: peaks.includes(h) })), [data, peaks]);
  const agenda = useMemo(() => groupByDay(scheduled ?? []), [scheduled]);
  const audienceTotal = data?.audience?.bands.reduce((a, b) => a + b.n, 0) ?? 0;
  const flagOn = useFlag("insights");
  useEffect(() => { trackEvent("insights_view"); }, []);

  if (!flagOn) return <div className="min-h-screen bg-background p-6 text-center text-sm text-muted-foreground">Insights are not available right now.</div>;

  return (
    <div className="min-h-screen bg-background pb-10">
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-border/40 bg-background/90 px-4 py-3 backdrop-blur-xl safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="flex-1 text-base font-semibold text-foreground">Insights</h1>
      </div>
      <div className="mx-auto max-w-md space-y-4 p-4">
        <div className="flex gap-2" role="group" aria-label="Time range">
          {RANGES.map(d => <button key={d} onClick={() => setDays(d)} aria-pressed={days === d} className={`rounded-full px-3 py-1 text-xs font-semibold ${days === d ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"}`}>{d} days</button>)}
        </div>

        {!data ? <p className="py-10 text-center text-sm text-muted-foreground">Loading…</p> : (
          <>
            <div className="grid grid-cols-2 gap-2">
              <div className={card}><Users className="mb-1 h-4 w-4 text-primary" /><p className="text-xl font-bold tabular-nums text-foreground" data-testid="reach">{data.reach.toLocaleString()}</p><p className="text-[11px] text-muted-foreground">People reached</p></div>
              <div className={card}><Eye className="mb-1 h-4 w-4 text-primary" /><p className="text-xl font-bold tabular-nums text-foreground" data-testid="views">{data.views.toLocaleString()}</p><p className="text-[11px] text-muted-foreground">Views (each person counted once per post or reel)</p></div>
            </div>

            <p className="text-sm text-muted-foreground" data-testid="followers">{data.followers.toLocaleString()} followers · {data.followers_gained >= 0 ? "+" : ""}{data.followers_gained.toLocaleString()} in the last {data.days} days</p>

            <div className={card}>
              <h2 className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">New viewers per day</h2>
              <div className="h-28" aria-hidden><ResponsiveContainer width="100%" height="100%"><BarChart data={data.daily}><XAxis dataKey="day" hide /><Tooltip contentStyle={tip} /><Bar dataKey="views" fill="#a78bfa" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>
            </div>

            <div className={card}>
              <h2 className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">When your audience is online</h2>
              {peaks.length === 0 ? <p className="text-sm text-muted-foreground">Not enough views yet to tell. It needs about 10.</p> : (
                <>
                  <p className="mb-2 text-sm text-foreground" data-testid="peaks">Best times to post: {peaks.map(peakLabel).join(", ")}</p>
                  <div className="h-20" aria-hidden><ResponsiveContainer width="100%" height="100%"><BarChart data={hourBars}><XAxis dataKey="h" hide /><Tooltip contentStyle={tip} /><Bar dataKey="v" fill="#34d399" radius={[3, 3, 0, 0]} /></BarChart></ResponsiveContainer></div>
                </>
              )}
            </div>

            <div className={card}>
              <h2 className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">Top posts and reels</h2>
              {data.top.length === 0 && <p className="text-sm text-muted-foreground">Nothing viewed in this period yet.</p>}
              <ul className="space-y-2">
                {data.top.map(t => (
                  <li key={`${t.kind}${t.id}`} className="flex items-center gap-2 text-sm">
                    <span className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-secondary">{t.thumb && <img src={t.thumb} alt="" className="h-full w-full object-cover" />}</span>
                    <span className="min-w-0 flex-1 truncate text-foreground">{t.kind === "reel" ? "Reel · " : ""}{t.caption || (t.kind === "reel" ? "Untitled reel" : "Untitled post")}</span>
                    <span className="font-semibold tabular-nums text-foreground">{t.views.toLocaleString()}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className={card}>
              <h2 className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">Who watches (adults)</h2>
              {data.audience ? (
                <ul className="space-y-1.5" data-testid="audience">
                  {data.audience.bands.map(b => <li key={b.band} className="flex items-center gap-2 text-sm"><span className="w-14 text-muted-foreground">{b.band}</span><span className="h-2 flex-1 overflow-hidden rounded-full bg-secondary"><span className="block h-full rounded-full bg-primary" style={{ width: `${percent(b.n, audienceTotal)}%` }} /></span><span className="w-10 text-right tabular-nums text-foreground">{percent(b.n, audienceTotal)}%</span></li>)}
                </ul>
              ) : <p className="text-sm text-muted-foreground" data-testid="no-audience">Age groups appear once at least 20 adult viewers have shared their age. Under-18s are never included, so nobody can be picked out.</p>}
            </div>
          </>
        )}

        <div className={card}>
          <h2 className="mb-2 flex items-center gap-1.5 text-xs uppercase tracking-wider text-muted-foreground"><CalendarClock className="h-4 w-4" /> Content calendar</h2>
          {scheduled === null && <p className="text-sm text-muted-foreground">Loading…</p>}
          {scheduled && scheduled.length === 0 && <p className="text-sm text-muted-foreground">Nothing scheduled. {peaks.length > 0 ? `Your audience is busiest around ${peakLabel(peaks[0])}.` : "Schedule a post when you create it (Premium Pro)."}</p>}
          {agenda.map(g => (
            <div key={g.day} className="mb-3 last:mb-0">
              <p className="mb-1 text-xs font-semibold text-foreground">{new Date(`${g.day}T12:00:00`).toLocaleDateString([], { weekday: "long", day: "numeric", month: "short" })}</p>
              <ul className="space-y-1.5">
                {g.items.map(it => (
                  <li key={it.id} className="flex items-center gap-2 text-sm">
                    <span className="h-9 w-9 shrink-0 overflow-hidden rounded-lg bg-secondary">{it.thumb && <img src={it.thumb} alt="" className="h-full w-full object-cover" />}</span>
                    <span className="min-w-0 flex-1 truncate text-foreground">{it.caption || "Untitled post"}</span>
                    <span className="text-xs tabular-nums text-muted-foreground">{new Date(it.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

export default InsightsPage;
