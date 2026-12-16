import { supabase } from "@/integrations/supabase/client";

export const MIN_SIGNUP_AGE = 13;
export const TEEN_CACHE_KEY = "primegram-teen-state";

export type DmPolicy = "following" | "none";
export type TeenContentLevel = "less" | "standard";
export type TeenControls = {
  daily_limit_minutes: number;
  quiet_on: boolean;
  quiet_from: string; // "HH:MM" or "HH:MM:SS"
  quiet_to: string;
  dm_policy: DmPolicy;
  content_level: TeenContentLevel;
};
export type TeenState = { isTeen: boolean; hasParent: boolean; controls: TeenControls | null };

/** Whole years between a "YYYY-MM-DD" birth date and `now`. */
export const ageOn = (dob: string, now = new Date()): number => {
  const [y, m, d] = dob.split("-").map(Number);
  let age = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) age -= 1;
  return age;
};

const validDate = (dob: string, now: Date) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const t = new Date(`${dob}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === dob && t <= now && Number(dob.slice(0, 4)) >= 1900;
};

/** A message for the sign-up form, or null when the birth date is fine. */
export const birthDateError = (dob: string, now = new Date()): string | null => {
  if (!validDate(dob, now)) return "Please enter a valid date of birth";
  if (ageOn(dob, now) < MIN_SIGNUP_AGE) return `You must be at least ${MIN_SIGNUP_AGE} to join Primegram`;
  return null;
};

const hhmm = (t: string) => t.slice(0, 5);

/** Teen state last fetched on this device, so settings and the time watcher can read it without waiting for the network. */
export const readTeenState = (): TeenState | null => {
  try {
    const v = JSON.parse(localStorage.getItem(TEEN_CACHE_KEY) || "null") as TeenState | null;
    return v && v.isTeen ? v : null;
  } catch { return null; }
};
const writeTeenState = (s: TeenState | null) => {
  if (s) localStorage.setItem(TEEN_CACHE_KEY, JSON.stringify(s)); else localStorage.removeItem(TEEN_CACHE_KEY);
  window.dispatchEvent(new Event("primegram:teen"));
};
export const clearTeenState = () => writeTeenState(null);

export type AgeStatus = { has_dob: boolean; is_teen: boolean; is_adult: boolean };
export const getAgeStatus = async (): Promise<AgeStatus | null> => {
  const { data, error } = await supabase.rpc("my_age_status");
  return error ? null : (data?.[0] ?? null);
};

/** Fetch whether the signed-in person is a teen, their parent controls, and cache it. Returns the age status. */
export const refreshTeenState = async (userId: string): Promise<AgeStatus | null> => {
  const status = await getAgeStatus();
  if (!status) return null;
  if (!status.is_teen) { writeTeenState(null); return status; }
  const [{ data: c }, { data: links }] = await Promise.all([
    supabase.from("teen_controls").select("daily_limit_minutes, quiet_on, quiet_from, quiet_to, dm_policy, content_level").eq("teen_id", userId).maybeSingle(),
    supabase.from("parent_links").select("parent_id").eq("teen_id", userId),
  ]);
  const controls: TeenControls | null = c ? {
    daily_limit_minutes: c.daily_limit_minutes, quiet_on: c.quiet_on, quiet_from: hhmm(c.quiet_from), quiet_to: hhmm(c.quiet_to),
    dm_policy: c.dm_policy === "none" ? "none" : "following", content_level: c.content_level === "standard" ? "standard" : "less",
  } : null;
  writeTeenState({ isTeen: true, hasParent: (links ?? []).length > 0, controls });
  return status;
};

/** What a parent's limits do to this device's own time settings: the stricter of the two wins. */
export const applyTeenTimeLimits = <T extends { dailyLimit: number; quietOn: boolean; quietFrom: string; quietTo: string }>(prefs: T, state = readTeenState()): T => {
  const c = state?.controls;
  if (!c) return prefs;
  const dailyLimit = c.daily_limit_minutes > 0 ? (prefs.dailyLimit > 0 ? Math.min(prefs.dailyLimit, c.daily_limit_minutes) : c.daily_limit_minutes) : prefs.dailyLimit;
  return c.quiet_on ? { ...prefs, dailyLimit, quietOn: true, quietFrom: c.quiet_from, quietTo: c.quiet_to } : { ...prefs, dailyLimit };
};

/** The most sensitive content a teen may see: never More, and Less when a parent (or the default) locks it. */
export const clampTeenLevel = <L extends "less" | "standard" | "more">(level: L, state = readTeenState()): L | "less" | "standard" => {
  if (!state) return level;
  if (state.controls?.content_level !== "standard") return "less";
  return level === "more" ? "standard" : level;
};

// ---- invites and supervision ----
export const createParentInvite = async (): Promise<string> => {
  const { data, error } = await supabase.rpc("create_parent_invite");
  if (error || !data) throw new Error(error?.message || "Couldn't make an invite");
  return data;
};
export const acceptParentInvite = async (code: string): Promise<string> => {
  const { data, error } = await supabase.rpc("accept_parent_invite", { _code: code });
  if (error || !data) throw new Error(error?.message || "That code isn't valid or has expired");
  return data;
};
export const endSupervision = async (teenId: string): Promise<void> => {
  const { error } = await supabase.rpc("end_supervision", { _teen: teenId });
  if (error) throw new Error(error.message);
};
export const setMyDateOfBirth = async (dob: string): Promise<void> => {
  const msg = birthDateError(dob);
  if (msg) throw new Error(msg);
  const { error } = await supabase.rpc("set_my_date_of_birth", { _dob: dob });
  if (error) throw new Error(error.message);
};
export const saveTeenControls = async (teenId: string, c: TeenControls): Promise<void> => {
  const { error } = await supabase.rpc("set_teen_controls", {
    _teen: teenId, _daily_limit: c.daily_limit_minutes, _quiet_on: c.quiet_on, _quiet_from: c.quiet_from, _quiet_to: c.quiet_to, _dm_policy: c.dm_policy, _content_level: c.content_level,
  });
  if (error) throw new Error(error.message);
};

export type SupervisedTeen = { teen_id: string; name: string; avatar_url: string | null; controls: TeenControls };
export const listSupervisedTeens = async (parentId: string): Promise<SupervisedTeen[]> => {
  const { data: links } = await supabase.from("parent_links").select("teen_id").eq("parent_id", parentId);
  const ids = (links ?? []).map(l => l.teen_id);
  if (!ids.length) return [];
  const [{ data: profiles }, { data: controls }] = await Promise.all([
    supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", ids),
    supabase.from("teen_controls").select("*").in("teen_id", ids),
  ]);
  const pm = new Map((profiles ?? []).map(p => [p.user_id, p]));
  const cm = new Map((controls ?? []).map(c => [c.teen_id, c]));
  return ids.map(id => {
    const c = cm.get(id);
    return {
      teen_id: id, name: pm.get(id)?.username || pm.get(id)?.display_name || "Teen", avatar_url: pm.get(id)?.avatar_url ?? null,
      controls: { daily_limit_minutes: c?.daily_limit_minutes ?? 0, quiet_on: c?.quiet_on ?? false, quiet_from: hhmm(c?.quiet_from ?? "22:00"), quiet_to: hhmm(c?.quiet_to ?? "07:00"), dm_policy: c?.dm_policy === "none" ? "none" : "following", content_level: c?.content_level === "standard" ? "standard" : "less" },
    };
  });
};
export type FollowOverviewRow = { kind: string; user_id: string; username: string | null; display_name: string | null; avatar_url: string | null };
export const getFollowOverview = async (teenId: string): Promise<FollowOverviewRow[]> => {
  const { data, error } = await supabase.rpc("teen_follow_overview", { _teen: teenId });
  if (error) throw new Error(error.message);
  return data ?? [];
};
