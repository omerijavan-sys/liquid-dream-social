import { trackEvent } from "@/utils/telemetry";
import { rpc } from "../shared/ui";

export type Status = { adult: boolean; phone: boolean; email: boolean; on: boolean };
export type Match = { user_id: string; username: string | null; display_name: string | null; avatar_url: string | null; is_verified: boolean };

export const contactError = (e: unknown): string => {
  const m = e instanceof Error ? e.message : (e as { message?: string } | null)?.message ?? "";
  return m && m.length < 160 ? m : "Something went wrong. Try again.";
};

export const loadStatus = async (): Promise<Status> => {
  const { data, error } = await rpc<Status>("contact_status");
  if (error) throw new Error(error.message);
  return data ?? { adult: false, phone: false, email: false, on: false };
};

export const setDiscoverable = async (on: boolean): Promise<void> => {
  const { error } = await rpc("set_discoverable", { _on: on });
  if (error) throw new Error(error.message);
  if (on) trackEvent("find_friends_on");
};

export const findContacts = async (hashes: string[]): Promise<Match[]> => {
  const { data, error } = await rpc<Match[]>("find_contacts", { _hashes: hashes });
  if (error) throw new Error(error.message);
  trackEvent("find_friends_search");
  return data ?? [];
};
