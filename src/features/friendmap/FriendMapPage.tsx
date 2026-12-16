import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, EyeOff, MapPin, Square } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { readTeenState } from "@/features/teen/teen";
import {
  EXPIRY_OPTIONS, MAX_VIEWERS, fetchCandidates, fetchFeed, freshnessLabel, getMapState, isPaused, isSharingNow, mapError,
  sendLocation, setGhost, setViewers, shouldSend, startSharing, stopSharing, timeLeftLabel, toggleId,
  type Candidate, type ExpiryHours, type FriendPin, type MapState,
} from "./friendMap";

type MapLib = typeof import("maplibre-gl");
type MapInstance = import("maplibre-gl").Map;
type MarkerInstance = import("maplibre-gl").Marker;

const STYLE = {
  version: 8 as const,
  sources: { osm: { type: "raster" as const, tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 19, attribution: "© OpenStreetMap contributors" } },
  layers: [{ id: "osm", type: "raster" as const, source: "osm" }],
};

const Avatar = ({ c, size = 36 }: { c: Pick<Candidate, "avatar_url" | "username" | "display_name">; size?: number }) => {
  const name = c.username || c.display_name || "?";
  return c.avatar_url
    ? <img src={c.avatar_url} alt="" style={{ width: size, height: size }} className="rounded-full object-cover" />
    : <span style={{ width: size, height: size }} className="flex items-center justify-center rounded-full bg-secondary text-sm font-semibold">{name[0]?.toUpperCase()}</span>;
};

const FriendMapPage = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const userId = user?.id;
  const teen = !!readTeenState()?.isTeen;
  const [state, setState] = useState<MapState | null>(null);
  const [pins, setPins] = useState<FriendPin[]>([]);
  const [people, setPeople] = useState<Candidate[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [hours, setHours] = useState<ExpiryHours>(8);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [mapFailed, setMapFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapInstance | null>(null);
  const lib = useRef<MapLib | null>(null);
  const markers = useRef<Map<string, MarkerInstance>>(new Map());
  const fitted = useRef(false);
  const last = useRef<{ lat: number; lng: number; at: number } | null>(null);

  const sharing = isSharingNow(state, now);
  const paused = isPaused(state, now);

  const refreshState = useCallback(async () => {
    try { const s = await getMapState(); setState(s); setPicked(p => (p.length ? p : s.viewers)); } catch (e) { toast.error(mapError(e)); }
  }, []);
  const refreshFeed = useCallback(async () => { try { setPins(await fetchFeed()); } catch { /* keep the old pins */ } }, []);

  useEffect(() => {
    if (!userId || teen) return;
    void refreshState(); void refreshFeed();
    void fetchCandidates(userId).then(setPeople).catch(() => undefined);
    const t = window.setInterval(() => { setNow(Date.now()); void refreshFeed(); }, 60_000);
    return () => window.clearInterval(t);
  }, [userId, teen, refreshState, refreshFeed]);

  // The map itself loads on demand, so the library stays out of the rest of the app.
  useEffect(() => {
    if (teen || !box.current) return;
    let dead = false;
    void (async () => {
      try {
        const ml = await import("maplibre-gl");
        await import("maplibre-gl/dist/maplibre-gl.css");
        if (dead || !box.current) return;
        lib.current = ml;
        map.current = new ml.Map({ container: box.current, style: STYLE, center: [20, 5], zoom: 1.6, attributionControl: { compact: true } });
        map.current.addControl(new ml.NavigationControl({ showCompass: false }), "top-right");
      } catch { if (!dead) setMapFailed(true); }
    })();
    const current = markers.current;
    return () => { dead = true; current.forEach(m => m.remove()); current.clear(); map.current?.remove(); map.current = null; };
  }, [teen]);

  // Friend pins
  useEffect(() => {
    const m = map.current, ml = lib.current;
    if (!m || !ml) return;
    const seen = new Set<string>();
    for (const p of pins) {
      seen.add(p.user_id);
      const label = `${p.display_name || p.username || "Friend"}, ${freshnessLabel(p.updated_at, now)}`;
      let mk = markers.current.get(p.user_id);
      if (!mk) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "h-10 w-10 overflow-hidden rounded-full border-2 border-white bg-secondary text-sm font-semibold shadow-lg";
        if (p.avatar_url) { const img = document.createElement("img"); img.src = p.avatar_url; img.alt = ""; img.className = "h-full w-full object-cover"; el.appendChild(img); }
        else el.textContent = (p.username || p.display_name || "?")[0]?.toUpperCase() ?? "?";
        mk = new ml.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(m);
        markers.current.set(p.user_id, mk);
      } else mk.setLngLat([p.lng, p.lat]);
      mk.getElement().setAttribute("aria-label", label);
      mk.getElement().title = label;
    }
    markers.current.forEach((mk, id) => { if (!seen.has(id)) { mk.remove(); markers.current.delete(id); } });
    if (pins.length && !fitted.current) { fitted.current = true; m.fitBounds(pins.reduce((b, p) => b.extend([p.lng, p.lat]), new ml.LngLatBounds([pins[0].lng, pins[0].lat], [pins[0].lng, pins[0].lat])), { padding: 70, maxZoom: 12, duration: 0 }); }
  }, [pins, now, mapFailed]);

  // Share your own spot, only while sharing is on, not paused and this screen is open
  useEffect(() => {
    if (!sharing || paused || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition(async pos => {
      const { latitude: lat, longitude: lng } = pos.coords;
      if (!shouldSend(last.current, lat, lng)) return;
      try {
        await sendLocation(lat, lng);
        last.current = { lat: Math.round(lat * 100) / 100, lng: Math.round(lng * 100) / 100, at: Date.now() };
      } catch (e) { toast.error(mapError(e)); }
    }, () => toast.error("Allow location access so friends can see you."), { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [sharing, paused]);

  // Sharing ended by the clock: re-read the state
  useEffect(() => {
    if (state?.enabled && !sharing) void refreshState();
  }, [state?.enabled, sharing, refreshState]);

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try { await fn(); if (ok) toast.success(ok); await refreshState(); await refreshFeed(); } catch (e) { toast.error(mapError(e)); } finally { setBusy(false); }
  };

  const start = () => run(async () => {
    await setViewers(picked);
    last.current = null;
    await startSharing(hours);
    setEditing(false);
  }, "Sharing is on");

  const stop = () => run(async () => { await stopSharing(); last.current = null; setPicked([]); }, "Sharing stopped and your location deleted");

  if (teen) {
    return (
      <div className="min-h-screen bg-background p-6 text-center">
        <button onClick={() => navigate(-1)} aria-label="Back" className="mb-6 block"><ArrowLeft className="h-5 w-5" /></button>
        <MapPin className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
        <p className="font-semibold text-foreground">Friend Map isn't available for teen accounts</p>
        <p className="mt-1 text-sm text-muted-foreground">This keeps your location private.</p>
      </div>
    );
  }

  const showSetup = !sharing || editing;
  return (
    <div className="flex h-screen flex-col bg-background">
      <div className="flex items-center gap-3 border-b border-border/40 px-4 py-3 safe-area-top">
        <button onClick={() => navigate(-1)} aria-label="Back"><ArrowLeft className="h-5 w-5" /></button>
        <h1 className="text-base font-semibold text-foreground">Friend Map</h1>
      </div>

      {sharing && (
        <div role="status" className="flex items-center justify-between gap-3 bg-emerald-500/15 px-4 py-2 text-sm text-emerald-200">
          <span>{paused ? "Ghost mode: friends can't see you" : "You're sharing your area (about 1 km)"} · {timeLeftLabel(state?.expires_at ?? null, now)}</span>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        <div ref={box} className="absolute inset-0" aria-label="Map" />
        {mapFailed && <p className="absolute inset-x-0 top-4 text-center text-sm text-muted-foreground">The map couldn't load. Your friends are listed below.</p>}
      </div>

      <div className="max-h-[48vh] overflow-y-auto border-t border-border/40 bg-background p-4 safe-area-bottom">
        {!showSetup && (
          <div className="space-y-3">
            <div className="flex gap-2">
              <button disabled={busy} onClick={() => void run(async () => { await setGhost(!paused); last.current = null; }, paused ? "You're visible again" : "Ghost mode on")} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-secondary px-3 py-2.5 text-sm font-semibold text-foreground">
                <EyeOff className="h-4 w-4" />{paused ? "Turn off ghost mode" : "Ghost mode"}
              </button>
              <button disabled={busy} onClick={stop} className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-destructive px-3 py-2.5 text-sm font-semibold text-destructive-foreground">
                <Square className="h-4 w-4" />Stop and delete
              </button>
            </div>
            <button onClick={() => setEditing(true)} className="text-sm text-muted-foreground underline">Change who can see me</button>
          </div>
        )}

        {showSetup && (
          <div className="space-y-3">
            <p className="text-sm text-foreground"><span className="font-semibold">Share my area.</span> Only the people you pick can see you, and only an area about 1 km wide. It's off until you start.</p>
            <div role="group" aria-label="How long" className="flex gap-2">
              {EXPIRY_OPTIONS.map(o => (
                <button key={o.hours} type="button" aria-pressed={hours === o.hours} onClick={() => setHours(o.hours)}
                  className={`flex-1 rounded-xl px-3 py-2 text-sm font-semibold ${hours === o.hours ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground"}`}>{o.label}</button>
              ))}
            </div>
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Who can see me ({picked.length}/{MAX_VIEWERS})</p>
            {people.length === 0 && <p className="text-sm text-muted-foreground">Follow people, or have them follow you, to share with them.</p>}
            <ul className="space-y-1">
              {people.map(c => (
                <li key={c.user_id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5">
                    <input type="checkbox" checked={picked.includes(c.user_id)} onChange={() => setPicked(p => toggleId(p, c.user_id))} className="h-4 w-4" aria-label={`Share with ${c.username || c.display_name || "this person"}`} />
                    <Avatar c={c} />
                    <span className="text-sm text-foreground">{c.display_name || c.username || "Someone"}{c.username ? <span className="text-muted-foreground"> @{c.username}</span> : null}</span>
                  </label>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted-foreground">People you pick get a notice. Your browser or phone asks for location permission next.</p>
            <div className="flex gap-2">
              {sharing && <button onClick={() => { setEditing(false); setPicked(state?.viewers ?? []); }} className="rounded-xl bg-secondary px-4 py-2.5 text-sm font-semibold">Cancel</button>}
              {sharing
                ? <button disabled={busy || !picked.length} onClick={() => void run(async () => { await setViewers(picked); setEditing(false); }, "Updated")} className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Save people</button>
                : <button disabled={busy || !picked.length} onClick={() => void start()} className="flex-1 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground disabled:opacity-50">Start sharing</button>}
            </div>
          </div>
        )}

        <p className="mb-1 mt-5 text-xs uppercase tracking-wider text-muted-foreground">Friends sharing with you</p>
        {pins.length === 0
          ? <p className="text-sm text-muted-foreground">Nobody is sharing with you right now.</p>
          : <ul className="space-y-2">{pins.map(p => (
              <li key={p.user_id}>
                <button type="button" onClick={() => map.current?.flyTo({ center: [p.lng, p.lat], zoom: 11 })} className="flex w-full items-center gap-3 text-left">
                  <Avatar c={p} />
                  <span className="text-sm text-foreground">{p.display_name || p.username || "Friend"} <span className="text-muted-foreground">· {freshnessLabel(p.updated_at, now)}</span></span>
                </button>
              </li>
            ))}</ul>}
      </div>
    </div>
  );
};

export default FriendMapPage;
