import { supabase } from "@/integrations/supabase/client";
import { deviceTz, rpc } from "../shared/ui";

export type Insights = {
  days: number; reach: number; views: number; followers: number; followers_gained: number;
  daily: { day: string; views: number }[];
  hours: number[];
  top: { kind: "post" | "reel"; id: string; views: number; caption: string | null; thumb: string | null }[];
  audience: { known: number; bands: { band: string; n: number }[] } | null;
};
export type Scheduled = { id: string; caption: string | null; thumb: string | null; media_type: string | null; at: string };

export const RANGES = [7, 30, 90] as const;

export const hourLabel = (h: number): string => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;

/** The busiest hours of the day (local), best first. Needs a few views to say anything. */
export const peakHours = (hours: number[], n = 3): number[] => {
  const total = hours.reduce((a, b) => a + b, 0);
  if (hours.length !== 24 || total < 10) return [];
  return hours.map((v, h) => ({ v, h })).filter(x => x.v > 0).sort((a, b) => b.v - a.v || a.h - b.h).slice(0, n).map(x => x.h);
};

export const peakLabel = (h: number): string => `${hourLabel(h)}–${hourLabel((h + 1) % 24)}`;

export const percent = (n: number, total: number): number => (total > 0 ? Math.round((n / total) * 100) : 0);

export const loadInsights = async (days: number): Promise<Insights> => {
  const { data, error } = await rpc<Insights>("creator_insights", { _days: days, _tz: deviceTz() });
  if (error || !data) throw new Error(error?.message ?? "Couldn't load insights");
  return data;
};

/** Posts the creator has scheduled (dated in the future), soonest first. */
export const loadScheduled = async (userId: string, now = new Date()): Promise<Scheduled[]> => {
  const { data, error } = await supabase.from("posts")
    .select("id, caption, thumbnail_url, media_url, media_type, created_at")
    .eq("user_id", userId).gt("created_at", now.toISOString()).order("created_at", { ascending: true }).limit(60);
  if (error) throw new Error(error.message);
  return (data ?? []).map(p => ({ id: p.id, caption: p.caption, thumb: p.thumbnail_url ?? (p.media_type === "image" ? p.media_url : null), media_type: p.media_type, at: p.created_at }));
};

const dayKey = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Scheduled posts grouped by local day, in date order. */
export const groupByDay = (items: Scheduled[]): { day: string; items: Scheduled[] }[] => {
  const map = new Map<string, Scheduled[]>();
  for (const it of items) { const k = dayKey(new Date(it.at)); map.set(k, [...(map.get(k) ?? []), it]); }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, list]) => ({ day, items: list }));
};
