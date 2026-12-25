import { trackEvent } from "@/utils/telemetry";
import { rpc, table } from "../shared/ui";

export type RemovalAction = {
  id: string; source_table: RemovedTable; reason: string; snapshot: { caption?: string | null; content?: string | null } | null; restored: boolean; created_at: string;
};
export type RemovedTable = "posts" | "reels" | "post_comments" | "reel_comments" | "xora_posts" | "xora_stories";

/** "post", "reel", "comment", "post on XORA"… for a removal's table. */
export const removedThing = (t: string): string =>
  ({ posts: "post", reels: "reel", post_comments: "comment", reel_comments: "comment", xora_posts: "post on XORA", xora_stories: "story on XORA" } as Record<string, string>)[t] ?? "post";
/** The words of what was removed, whichever table it came from. */
export const removedWords = (a: RemovalAction): string => (a.snapshot?.caption || a.snapshot?.content || "").trim();
/** Aurora AI's removals start their reason with "Aurora AI: ". */
export const byAuroraAI = (reason: string) => reason.startsWith("Aurora AI: ");
export type Appeal = {
  id: string; user_id: string; kind: "ban" | "removal"; action_id: string | null; message: string;
  status: "open" | "upheld" | "reversed"; reply: string | null; created_at: string;
};

export const APPEAL_WINDOW_DAYS = 30;
export const MIN_APPEAL = 10;
export const MAX_APPEAL = 1000;

/** The first problem with an appeal message, or null when it can be sent. */
export const appealError = (message: string): string | null => {
  const m = message.trim();
  if (m.length < MIN_APPEAL) return `Write at least ${MIN_APPEAL} characters so we understand`;
  if (m.length > MAX_APPEAL) return `Keep it under ${MAX_APPEAL} characters`;
  return null;
};

export const appealMessage = (e: unknown): string => {
  const m = e instanceof Error ? e.message : (e as { message?: string } | null)?.message ?? "";
  return m && m.length < 160 ? m : "Something went wrong. Try again.";
};

export const STATUS_LABEL: Record<Appeal["status"], string> = { open: "Waiting for a review", upheld: "Decision stands", reversed: "Reversed in your favour" };

/** Whether a removal is still inside the appeal window and not restored. */
export const canAppealRemoval = (a: RemovalAction, appeals: Appeal[], now = Date.now()): boolean =>
  !a.restored && !appeals.some(p => p.action_id === a.id) && now - new Date(a.created_at).getTime() < APPEAL_WINDOW_DAYS * 86_400_000;

export const submitAppeal = async (kind: "ban" | "removal", action: string | null, message: string): Promise<void> => {
  const { error } = await rpc("submit_appeal", { _kind: kind, _action: action, _message: message.trim() });
  if (error) throw new Error(error.message);
  trackEvent("appeal_sent");
};

export const loadMyRemovals = async (): Promise<RemovalAction[]> => {
  const { data, error } = await table("moderation_actions").select("id, source_table, reason, snapshot, restored, created_at").order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as RemovalAction[];
};

export const loadMyAppeals = async (): Promise<Appeal[]> => {
  const { data, error } = await table("appeals").select("*").order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return (data ?? []) as Appeal[];
};

export const decideAppeal = async (id: string, reverse: boolean, reply: string): Promise<string> => {
  const { data, error } = await rpc<string>("decide_appeal", { _id: id, _reverse: reverse, _reply: reply.trim() });
  if (error) throw new Error(error.message);
  return data ?? "";
};

export const removeContent = async (tableName: "posts" | "reels", id: string, reason: string): Promise<void> => {
  const { error } = await rpc("remove_content", { _table: tableName, _id: id, _reason: reason.trim() });
  if (error) throw new Error(error.message);
};
