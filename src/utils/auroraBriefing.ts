import { supabase } from "@/integrations/supabase/client";

const WMO: Record<number, string> = { 0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "cloudy", 45: "foggy", 48: "foggy", 51: "drizzly", 53: "drizzly", 55: "drizzly", 61: "rainy", 63: "rainy", 65: "heavy rain", 80: "showery", 81: "showery", 82: "stormy showers", 95: "thundery" };

async function weatherLine(): Promise<string> {
  try {
    const pos = await new Promise<GeolocationPosition>((res, rej) => {
      if (!navigator.geolocation) return rej(new Error("no geo"));
      navigator.geolocation.getCurrentPosition(res, rej, { timeout: 4000, maximumAge: 3600000 });
    });
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pos.coords.latitude}&longitude=${pos.coords.longitude}&current=temperature_2m,weather_code&daily=precipitation_probability_max&timezone=auto&forecast_days=1`, { signal: ctrl.signal });
    clearTimeout(t);
    const j = await r.json();
    const temp = Math.round(j.current.temperature_2m), sky = WMO[j.current.weather_code] ?? "fine";
    const rain = j.daily?.precipitation_probability_max?.[0];
    return `It's ${temp} degrees and ${sky}${rain >= 40 ? `, with a ${rain} percent chance of rain, so take an umbrella` : ""}.`;
  } catch { return ""; }
}

/** Spoken daily briefing: greeting, date, weather, unread messages and new followers. */
export async function buildBriefing(): Promise<string> {
  const now = new Date(), h = now.getHours();
  const hello = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const date = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
  const parts = [`${hello}. It's ${date}.`];
  const [{ data: u }, weather] = await Promise.all([supabase.auth.getUser(), weatherLine()]);
  if (weather) parts.push(weather);
  const me = u.user?.id;
  if (me) {
    const since = new Date(Date.now() - 86400000).toISOString();
    const [msgs, fol] = await Promise.all([
      supabase.from("messages").select("id", { count: "exact", head: true }).eq("receiver_id", me).eq("read", false).is("deleted_at", null),
      supabase.from("follows").select("id", { count: "exact", head: true }).eq("following_id", me).gte("created_at", since),
    ]);
    const m = msgs.count ?? 0, f = fol.count ?? 0;
    parts.push(m ? `You have ${m} unread message${m === 1 ? "" : "s"}.` : "No unread messages.");
    if (f) parts.push(`${f} new follower${f === 1 ? "" : "s"} in the last day.`);
  }
  parts.push("Want me to play some music?");
  return parts.join(" ");
}
