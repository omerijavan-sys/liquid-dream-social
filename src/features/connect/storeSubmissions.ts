/** Apps that Prime Store developers sent in for review, for Primegram admins. */
import { supabase } from "@/integrations/supabase/client";
import { rpc } from "@/features/shared/ui";

export interface StoreSubmission {
  id: string;
  user_id: string;
  developer_name: string | null;
  contact_email: string | null;
  app_name: string;
  summary: string;
  about: string;
  category: string;
  version: string;
  package_name: string | null;
  privacy_url: string;
  data_note: string;
  file_bytes: number | null;
  claimed_sha256: string | null;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  created_at: string;
  updated_at: string;
}

export async function loadSubmissions(): Promise<StoreSubmission[]> {
  const { data, error } = await rpc<StoreSubmission[]>("store_submissions_admin");
  if (error) throw new Error(error.message === "Admins only" ? "Only Primegram admins can see this." : "Couldn't load the apps. Try again in a minute.");
  return data ?? [];
}

/** Approves or rejects the app as it was read: a change made in the meantime is refused. */
export async function reviewSubmission(item: StoreSubmission, status: "approved" | "rejected", note: string): Promise<void> {
  const { error } = await rpc("store_submission_review", { p_id: item.id, p_status: status, p_note: note, p_seen: item.updated_at });
  if (error) throw new Error(error.message);
}

/** A ten minute link to the APK, so the admin can download it and check it before listing it. */
export async function submissionDownload(item: StoreSubmission): Promise<string> {
  const { data, error } = await supabase.functions.invoke("store-upload", { body: { action: "download", id: item.id } });
  if (error || !data?.url) throw new Error("Couldn't get the file. Try again in a minute.");
  return data.url as string;
}
