import { supabase } from "@/integrations/supabase/client";

export const MIN_DONATION_KES = 50;
export const GOAL_MIN_KES = 1000;
export const GOAL_MAX_KES = 1_000_000;
export const MAX_DAYS = 90;
export const PLATFORM_RATE = 0.1;
export const DONATION_CHOICES = [100, 200, 500, 1000, 2000, 5000] as const;
export const MAX_MESSAGE = 200;

export type Fundraiser = {
  id: string; organizer_id: string; title: string; story: string; goal_kes: number; ends_at: string;
  status: "active" | "ended" | "paused"; raised_kes: number; donors_count: number; created_at: string;
};
export type Donor = { donor_id: string | null; amount_kes: number; message: string | null; created_at: string };

export type Effective = "active" | "ended" | "paused";
/** A fundraiser whose end date has passed counts as ended even if nobody has closed it. */
export const effectiveStatus = (f: Pick<Fundraiser, "status" | "ends_at">, now = Date.now()): Effective =>
  f.status === "active" && Date.parse(f.ends_at) <= now ? "ended" : f.status;

export const progressPct = (raised: number, goal: number): number =>
  !(goal > 0) ? 0 : Math.max(0, Math.min(100, Math.round((Number(raised) / Number(goal)) * 100)));

export const daysLeft = (endsAt: string, now = Date.now()): number => Math.max(0, Math.ceil((Date.parse(endsAt) - now) / 86_400_000));

export const daysLeftLabel = (f: Pick<Fundraiser, "status" | "ends_at">, now = Date.now()): string => {
  const s = effectiveStatus(f, now);
  if (s === "paused") return "Paused";
  if (s === "ended") return "Ended";
  const d = daysLeft(f.ends_at, now);
  return d <= 1 ? "Ends today" : `${d} days left`;
};

export const kes = (n: number): string => `KES ${Math.round(Number(n)).toLocaleString("en-US")}`;

/** What the organizer receives from a donation (Primegram keeps 10%, and pays the payment fee). */
export const organizerShare = (amount: number): number => Math.round((amount - Math.round(amount * PLATFORM_RATE * 100) / 100) * 100) / 100;

export type FormInput = { title: string; story: string; goal: string; days: string };
export const validateForm = (f: FormInput): string | null => {
  const title = f.title.trim(), story = f.story.trim(), goal = Number(f.goal), days = Number(f.days);
  if (title.length < 3 || title.length > 80) return "Give it a title of 3 to 80 characters";
  if (story.length < 10 || story.length > 2000) return "Tell the story in 10 to 2000 characters";
  if (!Number.isFinite(goal) || goal < GOAL_MIN_KES || goal > GOAL_MAX_KES) return `The goal must be between ${GOAL_MIN_KES.toLocaleString("en-US")} and ${GOAL_MAX_KES.toLocaleString("en-US")} KES`;
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) return `Pick 1 to ${MAX_DAYS} days`;
  return null;
};

export const donationError = (amount: number): string | null =>
  !Number.isFinite(amount) || amount < MIN_DONATION_KES ? `The smallest donation is ${MIN_DONATION_KES} KES` : amount > 150000 ? "The most you can give at once is 150,000 KES" : null;

export const fundraiserError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : "";
  return m || "Something went wrong. Try again.";
};

export const shareUrl = (id: string): string => `${window.location.origin}/fundraisers/${id}`;

const num = (f: Fundraiser): Fundraiser => ({ ...f, goal_kes: Number(f.goal_kes), raised_kes: Number(f.raised_kes) });

export const listFundraisers = async (): Promise<Fundraiser[]> => {
  const { data, error } = await supabase.from("fundraisers").select("*").order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return ((data ?? []) as Fundraiser[]).map(num);
};
export const getFundraiser = async (id: string): Promise<Fundraiser | null> => {
  const { data } = await supabase.from("fundraisers").select("*").eq("id", id).maybeSingle();
  return data ? num(data as Fundraiser) : null;
};
export const getEligibility = async (): Promise<string | null> => {
  const { data, error } = await supabase.rpc("my_fundraiser_eligibility");
  if (error) throw error;
  return (data as string | null) ?? null;
};
export const createFundraiser = async (f: FormInput): Promise<string> => {
  const { data, error } = await supabase.rpc("create_fundraiser", { _title: f.title.trim(), _story: f.story.trim(), _goal: Number(f.goal), _days: Number(f.days) });
  if (error) throw error;
  return data as string;
};
export const endFundraiser = async (id: string): Promise<void> => { const { error } = await supabase.rpc("end_fundraiser", { _id: id }); if (error) throw error; };
export const adminSetStatus = async (id: string, status: Effective): Promise<void> => { const { error } = await supabase.rpc("admin_set_fundraiser_status", { _id: id, _status: status }); if (error) throw error; };
export const listDonors = async (id: string): Promise<Donor[]> => {
  const { data, error } = await supabase.rpc("fundraiser_donors", { _id: id, _limit: 50 });
  if (error) throw error;
  return ((data ?? []) as Donor[]).map(d => ({ ...d, amount_kes: Number(d.amount_kes) }));
};
export const organizerName = async (id: string): Promise<string> => {
  const { data } = await supabase.from("profiles").select("username, display_name").eq("user_id", id).maybeSingle();
  return data?.display_name || data?.username || "Organizer";
};
export const donorNames = async (ids: string[]): Promise<Map<string, string>> => {
  if (!ids.length) return new Map();
  const { data } = await supabase.from("profiles").select("user_id, username, display_name").in("user_id", ids);
  return new Map((data ?? []).map(p => [p.user_id, p.display_name || p.username || "Someone"]));
};
