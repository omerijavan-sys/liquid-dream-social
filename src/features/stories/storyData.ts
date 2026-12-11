import { supabase } from "@/integrations/supabase/client";
import { isVideoMedia } from "@/utils/media";

/** A story is a post with media_type "story". Others see it for 24 hours, or for good once it's in a highlight. */
export type StoryItem = { id: string; media_url: string; thumbnail_url: string | null; created_at: string };
export type Highlight = { id: string; title: string; cover_url: string | null; stories: StoryItem[] };
export type StoryViewer = { user_id: string; name: string; avatar_url: string | null; viewed_at: string };

const STORY_COLUMNS = "id, media_url, thumbnail_url, created_at";

/** Mark a story as seen by the signed-in user (never for your own story; repeat views are ignored). */
export const recordStoryView = async (storyId: string, viewerId: string) => {
  await supabase.from("story_views").upsert({ story_id: storyId, viewer_id: viewerId }, { onConflict: "story_id,viewer_id", ignoreDuplicates: true });
};

/** Which of these stories the signed-in user has already seen. */
export const getSeenStoryIds = async (viewerId: string, storyIds: string[]): Promise<Set<string>> => {
  if (!storyIds.length) return new Set();
  const { data } = await supabase.from("story_views").select("story_id").eq("viewer_id", viewerId).in("story_id", storyIds);
  return new Set((data ?? []).map((r) => r.story_id));
};

/** Everyone who viewed one of your stories, most recent first. Only the story's owner gets rows back. */
export const getStoryViewers = async (storyId: string): Promise<StoryViewer[]> => {
  const { data } = await supabase.from("story_views").select("viewer_id, viewed_at").eq("story_id", storyId).order("viewed_at", { ascending: false }).limit(500);
  const rows = data ?? [];
  if (!rows.length) return [];
  const { data: profiles } = await supabase.from("profiles").select("user_id, username, display_name, avatar_url").in("user_id", rows.map((r) => r.viewer_id));
  const byId = new Map((profiles ?? []).map((p) => [p.user_id, p]));
  return rows.map((r) => {
    const p = byId.get(r.viewer_id);
    return { user_id: r.viewer_id, name: p?.username || p?.display_name || "Primegram member", avatar_url: p?.avatar_url ?? null, viewed_at: r.viewed_at };
  });
};

export const getStoryViewCounts = async (storyIds: string[]): Promise<Map<string, number>> => {
  const counts = new Map<string, number>();
  if (!storyIds.length) return counts;
  const { data } = await supabase.from("story_views").select("story_id").in("story_id", storyIds).limit(5000);
  for (const r of data ?? []) counts.set(r.story_id, (counts.get(r.story_id) ?? 0) + 1);
  return counts;
};

/** Your own stories, including expired ones: the archive you build highlights from. */
export const getStoryArchive = async (ownerId: string): Promise<StoryItem[]> => {
  const { data } = await supabase.from("posts").select(STORY_COLUMNS).eq("user_id", ownerId).eq("media_type", "story").order("created_at", { ascending: false }).limit(200);
  return (data ?? []).filter((s): s is StoryItem => !!s.media_url);
};

export const getHighlights = async (ownerId: string): Promise<Highlight[]> => {
  const { data: highlights } = await supabase.from("story_highlights").select("id, title, cover_url").eq("user_id", ownerId).order("created_at", { ascending: true });
  if (!highlights?.length) return [];
  const { data: items } = await supabase.from("story_highlight_items").select("highlight_id, story_id").in("highlight_id", highlights.map((h) => h.id));
  const storyIds = [...new Set((items ?? []).map((i) => i.story_id))];
  const { data: stories } = storyIds.length
    ? await supabase.from("posts").select(STORY_COLUMNS).in("id", storyIds)
    : { data: [] as StoryItem[] };
  const byId = new Map((stories ?? []).filter((s): s is StoryItem => !!s.media_url).map((s) => [s.id, s]));
  return highlights
    .map((h) => ({
      ...h,
      stories: (items ?? [])
        .filter((i) => i.highlight_id === h.id)
        .map((i) => byId.get(i.story_id))
        .filter((s): s is StoryItem => !!s)
        .sort((a, b) => +new Date(a.created_at) - +new Date(b.created_at)),
    }))
    .filter((h) => h.stories.length > 0);
};

export const createHighlight = async (ownerId: string, title: string, stories: StoryItem[]) => {
  // A still image for the circle: a thumbnail, or the first photo (a video file can't be shown in an <img>).
  const cover = stories.map((s) => s.thumbnail_url || (isVideoMedia(s.media_url) ? null : s.media_url)).find(Boolean) ?? null;
  const { data, error } = await supabase.from("story_highlights").insert({ user_id: ownerId, title: title.trim(), cover_url: cover }).select("id").single();
  if (error) throw error;
  const { error: itemsError } = await supabase.from("story_highlight_items").insert(stories.map((s) => ({ highlight_id: data.id, story_id: s.id })));
  if (itemsError) {
    await supabase.from("story_highlights").delete().eq("id", data.id);
    throw itemsError;
  }
};

export const deleteHighlight = async (highlightId: string) => {
  const { error } = await supabase.from("story_highlights").delete().eq("id", highlightId);
  if (error) throw error;
};
