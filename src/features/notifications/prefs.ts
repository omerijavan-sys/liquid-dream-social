import { trackEvent } from "@/utils/telemetry";
import { table } from "../shared/ui";

/** What a person can switch off. Security, verification and moderation alerts can never be muted. */
export const KINDS: { key: string; label: string; hint: string }[] = [
  { key: "likes", label: "Likes", hint: "On your posts and reels" },
  { key: "comments", label: "Comments", hint: "On your posts and reels" },
  { key: "follows", label: "Followers", hint: "New followers and follow requests" },
  { key: "mentions", label: "Mentions and tags", hint: "When someone @mentions or tags you" },
  { key: "messages", label: "Messages", hint: "Direct messages" },
  { key: "groups", label: "Group chats", hint: "Messages in your groups" },
  { key: "calls", label: "Calls", hint: "Incoming voice and video calls" },
  { key: "money", label: "Money", hint: "Top-ups and money you receive" },
  { key: "other", label: "Everything else", hint: "Collabs, stickers, blends and map shares" },
];
export const KIND_KEYS = KINDS.map(k => k.key);

export type Prefs = { muted: string[]; calls_in_quiet: boolean };
export const DEFAULT_PREFS: Prefs = { muted: [], calls_in_quiet: true };

/** "HH:MM" to minutes after midnight, clamped to a valid day. */
export const toMinutes = (hhmm: string): number => {
  const [h, m] = String(hhmm).split(":").map(Number);
  const v = (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  return Math.min(Math.max(Math.round(v), 0), 1439);
};

/** Switches one kind on or off in a muted list. `on` means alerts are on. */
export const withKind = (muted: string[], key: string, on: boolean): string[] => {
  const rest = muted.filter(k => k !== key && KIND_KEYS.includes(k));
  return on ? rest : [...rest, key];
};

export const loadPrefs = async (userId: string): Promise<Prefs> => {
  const { data, error } = await table("notification_prefs").select("muted, calls_in_quiet").eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { muted: (data.muted ?? []) as string[], calls_in_quiet: data.calls_in_quiet !== false } : DEFAULT_PREFS;
};

export const savePrefs = async (userId: string, patch: Partial<Prefs>): Promise<void> => {
  const { error } = await table("notification_prefs").upsert({ user_id: userId, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(error.message);
  if (patch.muted?.length) trackEvent("notif_muted");
};

export type Quiet = { on: boolean; from: string; to: string };
/** What the server needs to know about quiet hours, and a signature to tell when it changed. */
export const quietPayload = (q: Quiet) => ({ quiet_on: q.on, quiet_from: toMinutes(q.from), quiet_to: toMinutes(q.to) });
export const quietSignature = (userId: string, q: Quiet) => `${userId}|${q.on ? 1 : 0}|${toMinutes(q.from)}|${toMinutes(q.to)}`;
