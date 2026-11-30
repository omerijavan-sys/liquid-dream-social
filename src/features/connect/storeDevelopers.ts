/** Prime Store developer registrations, for Primegram admins. */
import { rpc } from "@/features/shared/ui";

export interface StoreDeveloper {
  user_id: string;
  developer_name: string;
  contact_email: string;
  website: string | null;
  about: string;
  status: "pending" | "approved" | "rejected";
  review_note: string | null;
  created_at: string;
  updated_at: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
}

export async function loadDevelopers(): Promise<StoreDeveloper[]> {
  const { data, error } = await rpc<StoreDeveloper[]>("store_developers_admin");
  if (error) throw new Error(error.message === "Admins only" ? "Only Primegram admins can see this." : "Couldn't load the developers. Try again in a minute.");
  return data ?? [];
}

/** Approves or rejects the registration as it was read: an edit made in the meantime is refused. */
export async function reviewDeveloper(developer: StoreDeveloper, status: "approved" | "rejected", note: string): Promise<void> {
  const { error } = await rpc("store_developer_review", { p_user: developer.user_id, p_status: status, p_note: note, p_seen: developer.updated_at });
  if (error) throw new Error(error.message);
}
