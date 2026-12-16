import { supabase } from "@/integrations/supabase/client";

export const MAX_STORY_REPLY = 500;

export type StoryReplyTarget = {
  id: string;
  user_id: string;
  /** Still image, or the video's poster when there is one. */
  preview_url: string | null;
};

export type StoryReplyRow = {
  sender_id: string;
  receiver_id: string;
  content: string;
  media_type: "story_reply";
  media_url: string | null;
  shared_ref: string;
};

/** Build the DM row for a story reply, or null when there is nothing valid to send. */
export const buildStoryReply = (senderId: string | undefined, story: StoryReplyTarget | null, text: string): StoryReplyRow | null => {
  const content = text.trim().slice(0, MAX_STORY_REPLY);
  if (!senderId || !story || !content) return null;
  if (story.user_id === senderId) return null; // you can't reply to your own story
  return {
    sender_id: senderId,
    receiver_id: story.user_id,
    content,
    media_type: "story_reply",
    media_url: story.preview_url,
    shared_ref: story.id,
  };
};

/** Send a reply as a private message with a preview of the story. Returns true when it was sent. */
export const sendStoryReply = async (senderId: string | undefined, story: StoryReplyTarget | null, text: string): Promise<boolean> => {
  const row = buildStoryReply(senderId, story, text);
  if (!row) return false;
  const { error } = await supabase.from("messages").insert(row);
  return !error;
};
