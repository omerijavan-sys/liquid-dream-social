import { supabase } from "@/integrations/supabase/client";

export const EXPIRY_OPTIONS = [
  { hours: 1, label: "1 hour" },
  { hours: 8, label: "8 hours" },
  { hours: 24, label: "24 hours" },
] as const;
export type ExpiryHours = (typeof EXPIRY_OPTIONS)[number]["hours"];

export const MAX_VIEWERS = 50;
/** Send at least this often while sharing so a friend sees the pin is alive. */
export const REFRESH_MS = 5 * 60_000;

export type MapState = { enabled: boolean; ghost: boolean; expires_at: string | null; viewers: string[] };
export type FriendPin = { user_id: string; lat: number; lng: number; updated_at: string; expires_at: string; username: string | null; display_name: string | null; avatar_url: string | null };
export type Candidate = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null };

/** The server rounds to 2 decimals (about 1 km). The app rounds the same way, so it never even holds more. */
export const roundCoord = (n: number): number => Math.round(n * 100) / 100;

export const validPosition = (lat: number, lng: number): boolean =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;

/** Sharing is on only when it is switched on, has not expired and has not been paused. */
export const isSharingNow = (s: Pick<MapState, "enabled" | "expires_at"> | null, now = Date.now()): boolean =>
  !!s && s.enabled && !!s.expires_at && Date.parse(s.expires_at) > now;

export const isPaused = (s: Pick<MapState, "enabled" | "ghost" | "expires_at"> | null, now = Date.now()): boolean =>
  isSharingNow(s, now) && !!s?.ghost;

export const freshnessLabel = (iso: string, now = Date.now()): string => {
  const min = Math.floor((now - Date.parse(iso)) / 60_000);
  if (!Number.isFinite(min) || min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  return `${Math.floor(h / 24)} d ago`;
};

export const timeLeftLabel = (iso: string | null, now = Date.now()): string => {
  if (!iso) return "";
  const min = Math.ceil((Date.parse(iso) - now) / 60_000);
  if (min <= 0) return "expired";
  if (min < 60) return `${min} min left`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} h ${m} min left` : `${h} h left`;
};

/** Send a new spot only when the rounded spot changed, or the last one is getting old. */
export const shouldSend = (last: { lat: number; lng: number; at: number } | null, lat: number, lng: number, now = Date.now()): boolean => {
  if (!last) return true;
  if (roundCoord(lat) !== last.lat || roundCoord(lng) !== last.lng) return true;
  return now - last.at >= REFRESH_MS;
};

export const toggleId = (ids: string[], id: string): string[] =>
  ids.includes(id) ? ids.filter(x => x !== id) : ids.length >= MAX_VIEWERS ? ids : [...ids, id];

/** Clear wording for common failures. */
export const mapError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  if (/teen/i.test(m)) return "Friend Map isn't available for teen accounts.";
  return m || "Something went wrong. Try again.";
};

export const getMapState = async (): Promise<MapState> => {
  const { data, error } = await supabase.rpc("my_map_state");
  if (error) throw error;
  const r = data?.[0];
  return { enabled: !!r?.enabled, ghost: !!r?.ghost, expires_at: r?.expires_at ?? null, viewers: r?.viewers ?? [] };
};

export const setViewers = async (ids: string[]): Promise<void> => {
  const { error } = await supabase.rpc("set_map_viewers", { _viewers: ids });
  if (error) throw error;
};
export const startSharing = async (hours: ExpiryHours): Promise<string> => {
  const { data, error } = await supabase.rpc("start_map_sharing", { _hours: hours });
  if (error) throw error;
  return data as string;
};
export const stopSharing = async (): Promise<void> => {
  const { error } = await supabase.rpc("stop_map_sharing");
  if (error) throw error;
};
export const setGhost = async (on: boolean): Promise<void> => {
  const { error } = await supabase.rpc("set_map_ghost", { _on: on });
  if (error) throw error;
};
export const sendLocation = async (lat: number, lng: number): Promise<void> => {
  if (!validPosition(lat, lng)) return;
  const { error } = await supabase.rpc("update_my_location", { _lat: roundCoord(lat), _lng: roundCoord(lng) });
  if (error) throw error;
};

const profilesFor = async (ids: string[]): Promise<Map<string, Candidate>> => {
  if (!ids.length) return new Map();
  const { data } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids);
  return new Map((data ?? []).map(p => [p.user_id, p as Candidate]));
};

export const fetchFeed = async (): Promise<FriendPin[]> => {
  const { data, error } = await supabase.rpc("friend_map_feed");
  if (error) throw error;
  const rows = data ?? [];
  const pm = await profilesFor(rows.map(r => r.user_id));
  return rows.map(r => {
    const p = pm.get(r.user_id);
    return { user_id: r.user_id, lat: Number(r.lat), lng: Number(r.lng), updated_at: r.updated_at, expires_at: r.expires_at, username: p?.username ?? null, display_name: p?.display_name ?? null, avatar_url: p?.avatar_url ?? null };
  });
};

/** People you follow or who follow you: the only people the server lets you add. */
export const fetchCandidates = async (me: string): Promise<Candidate[]> => {
  const [a, b] = await Promise.all([
    supabase.from("follows").select("following_id").eq("follower_id", me).limit(300),
    supabase.from("follows").select("follower_id").eq("following_id", me).limit(300),
  ]);
  const ids = [...new Set([...(a.data ?? []).map(r => r.following_id), ...(b.data ?? []).map(r => r.follower_id)])].filter(x => x !== me);
  const pm = await profilesFor(ids);
  return ids.map(id => pm.get(id) ?? { user_id: id, username: null, display_name: null, avatar_url: null })
    .sort((x, y) => (x.username ?? "~").localeCompare(y.username ?? "~"));
};
