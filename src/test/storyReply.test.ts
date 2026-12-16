import { describe, expect, it, vi, beforeEach } from "vitest";

const insert = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ insert }) } }));

import { buildStoryReply, sendStoryReply, MAX_STORY_REPLY } from "@/features/stories/storyReply";

const story = { id: "s1", user_id: "owner", preview_url: "https://cdn/s1.jpg" };

describe("story replies", () => {
  beforeEach(() => insert.mockReset());

  it("builds a DM to the story owner carrying the story preview", () => {
    expect(buildStoryReply("me", story, "  love this  ")).toEqual({
      sender_id: "me", receiver_id: "owner", content: "love this", media_type: "story_reply", media_url: "https://cdn/s1.jpg", shared_ref: "s1",
    });
  });

  it("refuses empty text, signed-out senders and replies to your own story", () => {
    expect(buildStoryReply("me", story, "   ")).toBeNull();
    expect(buildStoryReply(undefined, story, "hi")).toBeNull();
    expect(buildStoryReply("owner", story, "hi")).toBeNull();
    expect(buildStoryReply("me", null, "hi")).toBeNull();
  });

  it("caps very long replies", () => {
    expect(buildStoryReply("me", story, "a".repeat(MAX_STORY_REPLY + 50))!.content).toHaveLength(MAX_STORY_REPLY);
  });

  it("reports whether the message was stored", async () => {
    insert.mockResolvedValueOnce({ error: null });
    expect(await sendStoryReply("me", story, "hi")).toBe(true);
    insert.mockResolvedValueOnce({ error: { message: "nope" } });
    expect(await sendStoryReply("me", story, "hi")).toBe(false);
    expect(await sendStoryReply("me", story, "")).toBe(false);
    expect(insert).toHaveBeenCalledTimes(2);
  });
});
