import { supabase } from "@/integrations/supabase/client";
import { clampTeenLevel } from "@/features/teen/teen";

/** How much sensitive content Explore and Reels may show this person. */
export type SensitiveLevel = "less" | "standard" | "more";
/** What a creator labels their post or reel: 0 not sensitive, 1 sensitive, 2 very sensitive. */
export type Sensitivity = 0 | 1 | 2;

export const SENSITIVE_LEVELS: { value: SensitiveLevel; label: string; desc: string }[] = [
  { value: "less", label: "Less", desc: "Hide anything creators labelled sensitive" },
  { value: "standard", label: "Standard", desc: "Hide only very sensitive content (graphic or violent)" },
  { value: "more", label: "More", desc: "Show everything creators allow in Explore and Reels" },
];

export const SENSITIVITY_LABELS: { value: Sensitivity; label: string; desc: string }[] = [
  { value: 0, label: "Not sensitive", desc: "Fine for everyone" },
  { value: 1, label: "Sensitive", desc: "Suggestive, edgy or upsetting for some people" },
  { value: 2, label: "Very sensitive", desc: "Graphic or violent" },
];

export const isSensitiveLevel = (v: unknown): v is SensitiveLevel => v === "less" || v === "standard" || v === "more";

/** The highest label this person's choice lets through. */
export const sensitivityCeiling = (level: SensitiveLevel): Sensitivity => (level === "less" ? 0 : level === "standard" ? 1 : 2);

/** Whether an item with this label may be shown at this level (unlabelled items always may). */
export const allowedAtLevel = (sensitivity: number | null | undefined, level: SensitiveLevel): boolean => (sensitivity ?? 0) <= sensitivityCeiling(level);

/** Keep only what this person's level allows (used where a query filter can't be applied). */
export const filterBySensitivity = <T extends { sensitivity?: number | null }>(items: T[], level: SensitiveLevel): T[] => items.filter(i => allowedAtLevel(i.sensitivity, level));

type Filterable<T> = { lte: (column: string, value: number) => T };
/** Add the sensitivity limit to a posts/reels query. Items with no label count as 0. */
export const withSensitivityLimit = <T extends Filterable<T>>(query: T, level: SensitiveLevel): T => (level === "more" ? query : query.lte("sensitivity", sensitivityCeiling(level)));

const PREFS_KEY = "primegram-content-prefs";

/** The level saved on this device (Standard until the person chooses). */
export const readSensitiveLevel = (): SensitiveLevel => {
  try {
    const v = (JSON.parse(localStorage.getItem(PREFS_KEY) || "{}") as { sensitiveContent?: unknown }).sensitiveContent;
    return clampTeenLevel(isSensitiveLevel(v) ? v : "standard");
  } catch { return "standard"; }
};

let syncedFor: string | null = null;
/** Once per sign-in: bring the level saved on the account to this device, so a choice made on the phone applies on the web too. */
export const syncSensitiveLevelFromAccount = async (userId: string): Promise<SensitiveLevel> => {
  if (syncedFor === userId) return readSensitiveLevel();
  syncedFor = userId;
  try {
    const { data } = await supabase.from("user_settings").select("prefs").eq("user_id", userId).maybeSingle();
    const remote = (data?.prefs as { sensitiveContent?: unknown } | null)?.sensitiveContent;
    if (isSensitiveLevel(remote) && remote !== readSensitiveLevel()) {
      const local = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}");
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...local, sensitiveContent: remote }));
      window.dispatchEvent(new Event("primegram:content-prefs"));
    }
  } catch { /* offline: keep the device's choice */ }
  return readSensitiveLevel();
};
