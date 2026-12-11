import { supabase } from "@/integrations/supabase/client";

/** Where the signed-in user stands with someone: following them, waiting on a request (private account), or neither. */
export type FollowState = "following" | "requested" | "none";

/**
 * Follow someone. Public accounts are followed at once; private accounts get a follow request
 * that they approve or decline. Returns what happened.
 */
export const followUser = async (targetId: string): Promise<Exclude<FollowState, "none">> => {
  const { data, error } = await supabase.rpc("follow_or_request", { p_target: targetId });
  if (error) throw error;
  return data === "requested" ? "requested" : "following";
};

/** Unfollow someone, or cancel a request you sent them. */
export const unfollowUser = async (targetId: string): Promise<void> => {
  const { data } = await supabase.auth.getUser();
  const me = data.user?.id;
  if (!me) throw new Error("Sign in first");
  const [follow, request] = await Promise.all([
    supabase.from("follows").delete().eq("follower_id", me).eq("following_id", targetId),
    supabase.from("follow_requests").delete().eq("requester_id", me).eq("target_id", targetId),
  ]);
  if (follow.error) throw follow.error;
  if (request.error) throw request.error;
};

/** Remove someone who follows you. They aren't told. */
export const removeFollower = async (followerId: string): Promise<void> => {
  const { error } = await supabase.rpc("remove_follower", { p_follower: followerId });
  if (error) throw error;
};

export const getFollowState = async (me: string, targetId: string): Promise<FollowState> => {
  const [follow, request] = await Promise.all([
    supabase.from("follows").select("id").eq("follower_id", me).eq("following_id", targetId).maybeSingle(),
    supabase.from("follow_requests").select("target_id").eq("requester_id", me).eq("target_id", targetId).maybeSingle(),
  ]);
  if (follow.data) return "following";
  return request.data ? "requested" : "none";
};

/** Ids of everyone the signed-in user has a pending request to. */
export const getRequestedIds = async (me: string): Promise<Set<string>> => {
  const { data } = await supabase.from("follow_requests").select("target_id").eq("requester_id", me);
  return new Set((data ?? []).map((r) => r.target_id));
};

export const followErrorMessage = (e: unknown) =>
  (e as { message?: string })?.message || "Couldn't update follow. Try again.";
