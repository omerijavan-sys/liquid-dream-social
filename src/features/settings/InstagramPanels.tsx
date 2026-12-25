import { trackEvent } from "@/utils/telemetry";
import { useCallback, useEffect, useMemo, useState } from "react";
import { readTeenState } from "@/features/teen/teen";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Download, Loader2, Lock, RotateCcw, Search, Trash2, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { LIST_LABEL, listPeople, personName, searchPeople, setOnList, type Person, type PersonList } from "@/lib/people";
import { getStoryArchive, type StoryItem } from "@/features/stories/storyData";
import { isVideoMedia } from "@/utils/media";
import { readPreference, savePreference } from "@/utils/preferences";
import { TIME_PREFS_KEY, readRawTimePrefs, readTimePrefs, todayMinutes, type TimePrefs } from "@/features/settings/timeManagement";

const card = "liquid-glass relative z-10 rounded-2xl p-4";
const errText = (e: unknown, fallback: string) => (e as { message?: string })?.message || fallback;

const Avatar = ({ p }: { p: Pick<Person, "avatar_url" | "username" | "display_name"> }) =>
  p.avatar_url
    ? <img src={p.avatar_url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
    : <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-sm font-semibold">{personName(p)[0]?.toUpperCase()}</div>;

const LIST_HELP: Record<PersonList, string> = {
  close_friends: "Share a story with Close friends and only the people here can see it. They aren't told when you add or remove them.",
  user_restricts: "Restricted people's comments on your posts are only visible to them and you. They won't know they're restricted.",
  user_mutes: "Muted people's posts and stories don't show up for you. They aren't told, and you still follow them.",
  user_favorites: "Posts from your favorites show up in the Favorites feed. Switch to it by tapping Primegram at the top of Home. They aren't told.",
};

/** Close friends, Restricted, Muted, Favorites: one list screen with search to add people. */
export const PeopleListPanel = ({ list }: { list: PersonList }) => {
  const { user } = useAuth();
  const me = user?.id;
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Person[]>([]);

  const load = useCallback(async () => {
    if (!me) return;
    setPeople(await listPeople(me, list));
    setLoading(false);
  }, [me, list]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (!query.trim()) { setResults([]); return; }
    const t = window.setTimeout(() => void searchPeople(query).then((r) => setResults(r.filter((p) => p.user_id !== me))), 250);
    return () => window.clearTimeout(t);
  }, [query, me]);

  const onList = useMemo(() => new Set(people.map((p) => p.user_id)), [people]);
  const toggle = async (p: Person) => {
    if (!me) return;
    const on = !onList.has(p.user_id);
    try {
      await setOnList(me, list, p.user_id, on);
      setPeople((cur) => (on ? [...cur, p] : cur.filter((x) => x.user_id !== p.user_id)));
    } catch (e) { toast.error(errText(e, "Couldn't update the list")); }
  };

  const row = (p: Person) => (
    <div key={p.user_id} className="flex items-center gap-3 py-2">
      <Avatar p={p} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-foreground">{p.username || p.display_name}</p>
        {p.display_name && p.username && <p className="truncate text-xs text-muted-foreground">{p.display_name}</p>}
      </div>
      <Button size="sm" variant={onList.has(p.user_id) ? "secondary" : "default"} onClick={() => void toggle(p)}>
        {onList.has(p.user_id) ? (list === "user_restricts" ? "Unrestrict" : list === "user_mutes" ? "Unmute" : "Remove") : "Add"}
      </Button>
    </div>
  );

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">{LIST_HELP[list]}</p>
      <label className="relative z-10 flex items-center gap-2 rounded-2xl bg-secondary/50 px-3 py-2.5">
        <Search className="h-4 w-4 text-muted-foreground" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search people" aria-label="Search people" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
        {query && <button type="button" onClick={() => setQuery("")} aria-label="Clear search"><X className="h-4 w-4 text-muted-foreground" /></button>}
      </label>
      {query.trim() ? (
        <div className={card}>{results.length ? results.map(row) : <p className="text-sm text-muted-foreground">No one found.</p>}</div>
      ) : loading ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : (
        <div className={card}>
          <p className="mb-1 text-xs font-semibold text-muted-foreground">{LIST_LABEL[list]} · {people.length}</p>
          {people.length ? people.map(row) : <p className="text-sm text-muted-foreground">No one yet. Search above to add people.</p>}
        </div>
      )}
    </div>
  );
};

/** Hidden Words: comments on your posts containing these words are hidden from everyone but their author and you. */
export const HiddenWordsPanel = () => {
  const { user } = useAuth();
  const [words, setWords] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    void supabase.from("user_settings").select("hidden_words").eq("user_id", user.id).maybeSingle().then(({ data }) => {
      setWords(data?.hidden_words ?? []);
      setLoading(false);
    });
  }, [user]);

  const save = async (next: string[]) => {
    if (!user) return;
    const prev = words;
    setWords(next);
    const { error } = await supabase.from("user_settings").upsert({ user_id: user.id, hidden_words: next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) { setWords(prev); toast.error(errText(error, "Couldn't save hidden words")); }
  };
  const add = () => {
    const items = draft.split(",").map((w) => w.trim().toLowerCase()).filter((w) => w && w.length <= 40);
    if (!items.length) return;
    if (words.length + items.length > 200) { toast.error("You can hide up to 200 words"); return; }
    setDraft("");
    void save([...new Set([...words, ...items])]);
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Comments on your posts that contain these words, phrases or emojis are hidden from everyone except the person who wrote them, and you. Separate several with commas.</p>
      <div className="flex gap-2">
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} placeholder="Add words, e.g. spoiler, scam" aria-label="Words to hide" />
        <Button onClick={add} disabled={!draft.trim() || loading}>Add</Button>
      </div>
      <div className={`${card} flex flex-wrap gap-2`}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : words.length === 0 ? <p className="text-sm text-muted-foreground">No hidden words yet.</p> : words.map((w) => (
          <span key={w} className="flex items-center gap-1 rounded-full bg-secondary px-3 py-1 text-xs text-foreground">
            {w}
            <button type="button" onClick={() => void save(words.filter((x) => x !== w))} aria-label={`Stop hiding ${w}`}><X className="h-3 w-3" /></button>
          </span>
        ))}
      </div>
    </div>
  );
};

type ArchivedPost = { id: string; media_url: string | null; thumbnail_url: string | null; media_type: string | null; caption: string | null };

/** Archive: posts you archived (restore them to your profile) and every story you've shared. */
export const ArchivePanel = () => {
  const { user } = useAuth();
  const [tab, setTab] = useState<"posts" | "stories">("posts");
  const [posts, setPosts] = useState<ArchivedPost[]>([]);
  const [stories, setStories] = useState<StoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const [p, s] = await Promise.all([
      supabase.from("posts").select("id, media_url, thumbnail_url, media_type, caption, archived_at").eq("user_id", user.id).not("archived_at", "is", null).order("archived_at", { ascending: false }).limit(300),
      getStoryArchive(user.id),
    ]);
    setPosts((p.data ?? []) as ArchivedPost[]);
    setStories(s);
    setLoading(false);
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  const restore = async (id: string) => {
    const { error } = await supabase.from("posts").update({ archived_at: null } as never).eq("id", id);
    if (error) { toast.error("Couldn't restore the post"); return; }
    toast.success("Shown on your profile again");
    setPosts((cur) => cur.filter((p) => p.id !== id));
    window.dispatchEvent(new Event("prime:posted"));
  };

  const thumb = (url: string | null, poster: string | null) =>
    url && !isVideoMedia(url) ? <img src={url} alt="" className="h-full w-full object-cover" loading="lazy" />
      : poster ? <img src={poster} alt="" className="h-full w-full object-cover" loading="lazy" />
      : <video src={url ?? undefined} muted playsInline preload="metadata" className="h-full w-full object-cover" />;

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {(["posts", "stories"] as const).map((t) => (
          <Button key={t} variant={tab === t ? "default" : "secondary"} className="flex-1" onClick={() => setTab(t)}>{t === "posts" ? "Posts archive" : "Stories archive"}</Button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {tab === "posts" ? "Only you can see posts you archive. Restore one to put it back on your profile." : "Every story you share is kept here, only for you. Add them to highlights from your profile."}
      </p>
      {loading ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : (
        <div className="grid grid-cols-3 gap-1">
          {tab === "posts" && posts.map((p) => (
            <div key={p.id} className="relative aspect-square overflow-hidden rounded-md bg-secondary">
              {p.media_url ? thumb(p.media_url, p.thumbnail_url) : <p className="p-2 text-[10px]">{p.caption}</p>}
              <button type="button" onClick={() => void restore(p.id)} className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded-md bg-black/65 py-1 text-[10px] font-semibold text-white">
                <RotateCcw className="h-3 w-3" />Show on profile
              </button>
            </div>
          ))}
          {tab === "stories" && stories.map((s) => (
            <div key={s.id} className="relative aspect-[9/16] overflow-hidden rounded-md bg-secondary">
              {thumb(s.media_url, s.thumbnail_url)}
              <span className="absolute left-1 top-1 rounded bg-black/60 px-1 text-[9px] text-white">{new Date(s.created_at).toLocaleDateString()}</span>
            </div>
          ))}
        </div>
      )}
      {!loading && ((tab === "posts" && !posts.length) || (tab === "stories" && !stories.length)) && (
        <p className={`${card} text-sm text-muted-foreground`}>{tab === "posts" ? "No archived posts. Archive one from its ⋯ menu." : "No stories yet."}</p>
      )}
    </div>
  );
};

type ActivityComment = { id: string; post_id: string; content: string; created_at: string };

/** Your activity: time spent, likes and comments, like Instagram's activity center. */
export const YourActivityPanel = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"time" | "likes" | "comments">("time");
  const [likes, setLikes] = useState<ArchivedPost[]>([]);
  const [comments, setComments] = useState<ActivityComment[]>([]);
  const minutes = todayMinutes();
  const week = useMemo(() => {
    const days: { label: string; minutes: number }[] = [];
    const prefs = readTimePrefs();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      days.push({ label: d.toLocaleDateString(undefined, { weekday: "short" }), minutes: Math.round((prefs.usage[key] ?? 0) / 60) });
    }
    return days;
  }, []);

  useEffect(() => {
    if (!user) return;
    if (tab === "likes") {
      void (async () => {
        const { data } = await supabase.from("post_likes").select("post_id").eq("user_id", user.id).order("created_at", { ascending: false }).limit(120);
        const ids = (data ?? []).map((d) => d.post_id);
        if (!ids.length) { setLikes([]); return; }
        const { data: p } = await supabase.from("posts").select("id, media_url, thumbnail_url, media_type, caption").in("id", ids);
        setLikes((p ?? []) as ArchivedPost[]);
      })();
    }
    if (tab === "comments") {
      void supabase.from("post_comments").select("id, post_id, content, created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(200)
        .then(({ data }) => setComments((data ?? []) as ActivityComment[]));
    }
  }, [tab, user]);

  const unlike = async (postId: string) => {
    if (!user) return;
    const { error } = await supabase.from("post_likes").delete().eq("post_id", postId).eq("user_id", user.id);
    if (error) toast.error("Couldn't unlike"); else setLikes((cur) => cur.filter((p) => p.id !== postId));
  };
  const deleteComment = async (id: string) => {
    const { error } = await supabase.from("post_comments").delete().eq("id", id);
    if (error) toast.error("Couldn't delete the comment"); else setComments((cur) => cur.filter((c) => c.id !== id));
  };
  const max = Math.max(1, ...week.map((d) => d.minutes));

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        {(["time", "likes", "comments"] as const).map((t) => (
          <Button key={t} variant={tab === t ? "default" : "secondary"} className="flex-1 capitalize" onClick={() => setTab(t)}>{t === "time" ? "Time spent" : t}</Button>
        ))}
      </div>
      {tab === "time" && (
        <div className={card}>
          <p className="text-2xl font-bold text-foreground">{minutes < 60 ? `${minutes}m` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`}</p>
          <p className="text-xs text-muted-foreground">Today on this device</p>
          <div className="mt-4 flex h-28 items-end gap-2" role="img" aria-label={`Minutes per day this week: ${week.map((d) => `${d.label} ${d.minutes}`).join(", ")}`}>
            {week.map((d, i) => (
              <div key={i} className="flex flex-1 flex-col items-center gap-1">
                <div className="w-full rounded-t bg-primary/80" style={{ height: `${Math.max(2, (d.minutes / max) * 88)}px` }} />
                <span className="text-[10px] text-muted-foreground">{d.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === "likes" && (
        likes.length ? (
          <div className="grid grid-cols-3 gap-1">
            {likes.map((p) => (
              <div key={p.id} className="relative aspect-square overflow-hidden rounded-md bg-secondary">
                {p.media_url && !isVideoMedia(p.media_url) ? <img src={p.media_url} alt="" className="h-full w-full object-cover" loading="lazy" /> : p.thumbnail_url ? <img src={p.thumbnail_url} alt="" className="h-full w-full object-cover" /> : <p className="p-2 text-[10px]">{p.caption}</p>}
                <button type="button" onClick={() => void unlike(p.id)} className="absolute inset-x-1 bottom-1 rounded-md bg-black/65 py-1 text-[10px] font-semibold text-white">Unlike</button>
              </div>
            ))}
          </div>
        ) : <p className={`${card} text-sm text-muted-foreground`}>Posts you like show up here.</p>
      )}
      {tab === "comments" && (
        <div className={`${card} divide-y divide-white/10`}>
          {comments.length ? comments.map((c) => (
            <div key={c.id} className="flex items-start gap-3 py-2">
              <button type="button" onClick={() => navigate(`/?post=${c.post_id}`)} className="min-w-0 flex-1 text-left">
                <p translate="no" className="text-sm text-foreground">{c.content}</p>
                <p className="text-[11px] text-muted-foreground">{new Date(c.created_at).toLocaleString()}</p>
              </button>
              <button type="button" onClick={() => void deleteComment(c.id)} aria-label="Delete comment"><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
            </div>
          )) : <p className="text-sm text-muted-foreground">Comments you write show up here.</p>}
        </div>
      )}
    </div>
  );
};

/** Daily limit and quiet mode. Kept on this device, like Instagram's time management. */
export const TimeManagementPanel = () => {
  const [prefs, setPrefs] = useState<TimePrefs>(readRawTimePrefs);
  const parent = readTeenState()?.controls;
  const update = (patch: Partial<TimePrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    savePreference(TIME_PREFS_KEY, next);
    window.dispatchEvent(new Event("prime:time-prefs"));
  };
  return (
    <div className="space-y-3">
      {parent && (parent.daily_limit_minutes > 0 || parent.quiet_on) && (
        <div className={`${card} flex items-start gap-2`} role="note">
          <Lock className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <p className="text-xs text-muted-foreground">Set by your parent: {parent.daily_limit_minutes > 0 ? `daily limit ${parent.daily_limit_minutes} min` : "no daily limit"}{parent.quiet_on ? `, quiet hours ${parent.quiet_from} to ${parent.quiet_to}` : ""}. You can set stricter limits for yourself below.</p>
        </div>
      )}
      <div className={card}>
        <p className="text-sm font-semibold text-foreground">Daily limit</p>
        <p className="mb-3 text-xs text-muted-foreground">Get a reminder to close Primegram once you've spent this long today. Today: {todayMinutes()} min.</p>
        <div className="grid grid-cols-4 gap-2">
          {[0, 15, 30, 45, 60, 90, 120, 180].map((m) => (
            <Button key={m} size="sm" variant={prefs.dailyLimit === m ? "default" : "secondary"} onClick={() => update({ dailyLimit: m })}>{m === 0 ? "Off" : m < 60 ? `${m}m` : `${m / 60}h`}</Button>
          ))}
        </div>
      </div>
      <div className={`${card} space-y-3`}>
        <div className="flex items-center justify-between gap-3">
          <span><span className="block text-sm font-semibold text-foreground">Quiet mode</span><span className="block text-xs text-muted-foreground">No message or new-post pop-ups during these hours (calls still ring). You'll see a reminder that it's on when you open the app.</span></span>
          <Switch checked={prefs.quietOn} onCheckedChange={(v) => update({ quietOn: v })} aria-label="Quiet mode" />
        </div>
        {prefs.quietOn && (
          <div className="flex items-center gap-2 text-sm">
            <label className="flex flex-1 flex-col text-xs text-muted-foreground">From<input type="time" value={prefs.quietFrom} onChange={(e) => update({ quietFrom: e.target.value })} className="mt-1 rounded-xl bg-secondary/50 px-3 py-2 text-foreground" /></label>
            <label className="flex flex-1 flex-col text-xs text-muted-foreground">To<input type="time" value={prefs.quietTo} onChange={(e) => update({ quietTo: e.target.value })} className="mt-1 rounded-xl bg-secondary/50 px-3 py-2 text-foreground" /></label>
          </div>
        )}
      </div>
      <div className={`${card} flex items-center justify-between gap-3`}>
        <span><span className="block text-sm font-semibold text-foreground">Take a break reminders</span><span className="block text-xs text-muted-foreground">A nudge after every 20 minutes of scrolling in one go.</span></span>
        <Switch checked={prefs.breakReminder} onCheckedChange={(v) => update({ breakReminder: v })} aria-label="Take a break reminders" />
      </div>
    </div>
  );
};

/** Tags and mentions: who can tag you, whether tags need your OK, and posts you're tagged in. */
export const TagsPanel = () => {
  const { user } = useAuth();
  const [allow, setAllow] = useState(true);
  const [approve, setApprove] = useState(false);
  const [tagged, setTagged] = useState<{ post_id: string; caption: string | null; approved: boolean }[]>([]);
  const tbl = (t: string) => (supabase.from as unknown as (t: string) => any)(t); // eslint-disable-line @typescript-eslint/no-explicit-any
  useEffect(() => {
    if (!user) return;
    void tbl("user_settings").select("allow_tags, approve_tags").eq("user_id", user.id).maybeSingle().then(({ data }: { data: { allow_tags?: boolean; approve_tags?: boolean } | null }) => { setAllow(data?.allow_tags ?? true); setApprove(data?.approve_tags ?? false); });
    void (async () => {
      const { data } = await tbl("post_tags").select("post_id, approved").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
      const rows = (data ?? []) as { post_id: string; approved: boolean }[];
      const ids = rows.map((d) => d.post_id);
      const { data: p } = ids.length ? await supabase.from("posts").select("id, caption").in("id", ids) : { data: [] };
      const ok = new Map(rows.map((r) => [r.post_id, r.approved]));
      setTagged((p ?? []).map((x) => ({ post_id: x.id, caption: x.caption, approved: ok.get(x.id) ?? true })));
    })();
  }, [user]);
  const save = async (patch: { allow_tags?: boolean; approve_tags?: boolean }, undo: () => void) => {
    if (!user) return;
    const { error } = await tbl("user_settings").upsert({ user_id: user.id, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    if (error) { undo(); toast.error("Couldn't save"); }
  };
  const toggle = (v: boolean) => { setAllow(v); void save({ allow_tags: v }, () => setAllow(!v)); };
  const toggleApprove = (v: boolean) => { if (v) trackEvent("tag_approval_on"); setApprove(v); void save({ approve_tags: v }, () => setApprove(!v)); };
  const untag = async (postId: string) => {
    if (!user) return;
    const { error } = await supabase.from("post_tags").delete().eq("post_id", postId).eq("user_id", user.id);
    if (error) toast.error("Couldn't remove the tag"); else setTagged((cur) => cur.filter((t) => t.post_id !== postId));
  };
  const accept = async (postId: string) => {
    const { error } = await (supabase.rpc as unknown as (f: string, a: Record<string, unknown>) => Promise<{ error: unknown }>)("approve_tag", { _post: postId });
    if (error) toast.error("Couldn't approve the tag"); else setTagged((cur) => cur.map((t) => (t.post_id === postId ? { ...t, approved: true } : t)));
  };
  return (
    <div className="space-y-3">
      <div className={`${card} flex items-center justify-between gap-3`}>
        <span><span className="block text-sm font-semibold text-foreground">Allow tags from everyone</span><span className="block text-xs text-muted-foreground">When off, only people you follow can tag you. People you've blocked can never tag you.</span></span>
        <Switch checked={allow} onCheckedChange={toggle} aria-label="Allow tags from everyone" />
      </div>
      <div className={`${card} flex items-center justify-between gap-3`}>
        <span><span className="block text-sm font-semibold text-foreground">Approve tags first</span><span className="block text-xs text-muted-foreground">New tags stay hidden from your profile until you approve them.</span></span>
        <Switch checked={approve} onCheckedChange={toggleApprove} aria-label="Approve tags first" />
      </div>
      <div className={card}>
        <p className="mb-2 text-sm font-semibold text-foreground">Posts you're tagged in</p>
        {tagged.length === 0 ? <p className="text-sm text-muted-foreground">You're not tagged in any posts.</p> : tagged.map((t) => (
          <div key={t.post_id} className="flex items-center gap-3 border-t border-white/10 py-2 first:border-0">
            <p className="min-w-0 flex-1 truncate text-sm text-foreground">{t.caption || "Post"}{!t.approved && <span className="ml-2 text-xs text-amber-400">Waiting for you</span>}</p>
            {!t.approved && <Button size="sm" onClick={() => void accept(t.post_id)}>Approve</Button>}
            <Button size="sm" variant="secondary" onClick={() => void untag(t.post_id)}>{t.approved ? "Remove me" : "Decline"}</Button>
          </div>
        ))}
      </div>
    </div>
  );
};

/** Like counts: hide the number of likes on other people's posts. */
export const LikeCountsPanel = () => {
  const [hide, setHide] = useState(() => readPreference("hide-like-counts", false));
  return (
    <div className="space-y-3">
      <div className={`${card} flex items-center justify-between gap-3`}>
        <span><span className="block text-sm font-semibold text-foreground">Hide like counts</span><span className="block text-xs text-muted-foreground">You won't see the number of likes on other people's posts. To hide the count on your own post, use Hide like count in its ⋯ menu.</span></span>
        <Switch checked={hide} onCheckedChange={(v) => { setHide(v); savePreference("hide-like-counts", v); }} aria-label="Hide like counts" />
      </div>
    </div>
  );
};

/** Download your information: everything you've shared, as one JSON file. */
export const DownloadDataPanel = () => {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const me = user.id;
      const q = async (table: string, column: string) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data } = await (supabase.from(table as any) as any).select("*").eq(column, me).limit(5000);
        return data ?? [];
      };
      const [profile, posts, reels, comments, likes, saves, follows, followers, messagesSent, messagesReceived, settings, highlights, notes] = await Promise.all([
        q("profiles", "user_id"), q("posts", "user_id"), q("reels", "user_id"), q("post_comments", "user_id"), q("post_likes", "user_id"),
        q("post_saves", "user_id"), q("follows", "follower_id"), q("follows", "following_id"), q("messages", "sender_id"), q("messages", "receiver_id"),
        q("user_settings", "user_id"), q("story_highlights", "user_id"), q("user_notes", "user_id"),
      ]);
      const blob = new Blob([JSON.stringify({
        exported_at: new Date().toISOString(),
        account: { id: me, email: user.email },
        profile, posts, reels, comments, likes, saved_posts: saves, following: follows, followers,
        messages: { sent: messagesSent, received: messagesReceived }, settings, highlights, notes,
      }, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `primegram-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success("Your information is downloading");
    } catch (e) { toast.error(errText(e, "Couldn't prepare your download")); }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <div className={card}>
        <p className="text-sm font-semibold text-foreground">Download your information</p>
        <p className="mb-3 text-xs text-muted-foreground">A copy of your profile, posts, reels, comments, likes, saved posts, followers, following, messages and settings, as a JSON file. Photos and videos are included as links.</p>
        <Button onClick={() => void run()} disabled={busy} className="w-full">{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}Download</Button>
      </div>
    </div>
  );
};
