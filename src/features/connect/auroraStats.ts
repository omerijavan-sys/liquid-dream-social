/** Numbers for the other Aurora apps and the Prime Store reviews, served to Primegram admins only. */
import { supabase } from "@/integrations/supabase/client";

/** The database the other apps use. The publishable key is public by design; the function checks the caller. */
const APPS_URL = "https://zvtttwmqrdmsdiwaaqoz.supabase.co";
const APPS_KEY = "sb_publishable_LT2jyQQzZWxGNKwdebVebA_E5OTtL9c";

export interface AppStat {
  id: string;
  name: string;
  url: string | null;
  /** Null for apps with no web page to visit (Android only). */
  visitors: { today: number; week: number; month: number } | null;
  daily: { day: string; visitors: number }[];
  /** Download taps in Prime Store. Null for apps that are not downloaded. */
  downloads: { week: number; month: number; total: number } | null;
  facts: { label: string; value: number }[];
}

export interface AppsReport {
  generatedAt: string;
  /** First day anything was counted, or null before counting starts. */
  countingSince: string | null;
  apps: AppStat[];
}

export interface StoreReview {
  id: string;
  app: string;
  stars: number;
  name: string;
  body: string;
  when: string;
  /** Why other people cannot see it, or null while it is public. */
  hiddenBy: "reports" | "owner" | null;
  /** An admin chose to show it, so reports no longer hide it. */
  approved: boolean;
  reports: number;
  /** Reported and not yet decided by an admin. */
  attention: boolean;
}

export type ReviewAction = "hide" | "show" | "delete";

/** Calls the admin function with the signed-in person's token; the function checks they are an admin. */
async function ask<T>(query: string, change?: { review: string; action: ReviewAction }): Promise<T> {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("Sign in again to see this.");
  const response = await fetch(`${APPS_URL}/functions/v1/aurora-stats${query}`, {
    method: change ? "POST" : "GET",
    headers: { apikey: APPS_KEY, "x-primegram-token": token, ...(change ? { "Content-Type": "application/json" } : {}) },
    body: change ? JSON.stringify(change) : undefined,
  });
  if (response.status === 404) throw new Error("The apps counter isn't switched on yet.");
  if (response.status === 401 || response.status === 403) throw new Error("Only Primegram admins can see this.");
  if (response.status === 409) throw new Error("That review is already gone.");
  if (!response.ok) throw new Error(change ? "Couldn't change the review. Try again in a minute." : "Couldn't load this. Try again in a minute.");
  return (await response.json()) as T;
}

export const loadAppsReport = () => ask<AppsReport>("");
export const loadReviews = () => ask<StoreReview[]>("?reviews");
export const moderateReview = async (review: string, action: ReviewAction): Promise<void> => {
  await ask<{ ok: true }>("", { review, action });
};
