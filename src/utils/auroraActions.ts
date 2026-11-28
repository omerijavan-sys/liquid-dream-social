import { supabase } from "@/integrations/supabase/client";

/** Pages Aurora may open by voice. Anything not listed here is refused. */
export const ROUTES: Record<string, string> = {
  home: "/", music: "/", feed: "/", sports: "/sports", movies: "/movies", reels: "/reels", profile: "/profile",
  messages: "/messages", chats: "/messages", wallet: "/wallet", settings: "/settings", search: "/search",
  discover: "/discover", create: "/create", post: "/create", notifications: "/notifications", extreme: "/extreme",
  help: "/help", top: "/top", meet: "/meet", random: "/random", bots: "/bots", crush: "/crush",
};

export type AuroraAction =
  | { type: "navigate"; page: string }
  | { type: "search"; query: string }
  | { type: "message"; username: string }
  | { type: "profile"; username: string }
  | { type: "back" }
  | { type: "reload" }
  | { type: "scroll"; direction: "up" | "down" }
  | { type: "play"; query: string }
  | { type: "music"; cmd: "pause" | "resume" | "next" | "prev" | "stop" | "open" };

const TAG = /^\s*\[\[ACTION:(\{[\s\S]*?\})\]\]\s*/;

/** Splits a streamed reply into the optional leading action tag and the spoken text. */
export function splitAction(full: string): { action: AuroraAction | null; text: string; pending: boolean } {
  const m = full.match(TAG);
  if (m) {
    let action: AuroraAction | null = null;
    try { action = JSON.parse(m[1]) as AuroraAction; } catch { /* ignore */ }
    return { action, text: full.slice(m[0].length), pending: false };
  }
  // tag still streaming in: hide it from the screen and voice
  if (/^\s*\[\[/.test(full) && !full.includes("]]")) return { action: null, text: "", pending: true };
  return { action: null, text: full, pending: false };
}

const clean = (s: unknown) => String(s ?? "").replace(/[^\p{L}\p{N}_. -]/gu, "").trim().slice(0, 40);

/** Runs one action. Returns a short note when it could not be done (spoken back to the user). */
export async function runAction(a: AuroraAction, navigate: (to: string | number) => void): Promise<string | null> {
  switch (a?.type) {
    case "navigate": {
      if (String(a.page ?? "").toLowerCase() === "music") return runAction({ type: "music", cmd: "open" }, navigate);
      const path = ROUTES[String(a.page ?? "").toLowerCase()];
      if (!path) return "I can't open that page.";
      navigate(path); return null;
    }
    case "search": {
      const q = String(a.query ?? "").trim().slice(0, 80);
      if (!q) return null;
      navigate(`/search?q=${encodeURIComponent(q)}`); return null;
    }
    case "message":
    case "profile": {
      const name = clean(a.username).replace(/^@/, "");
      if (!name) return "Who should I look for?";
      const { data } = await supabase.from("profiles").select("user_id, username, display_name").or(`username.ilike.${name},display_name.ilike.${name}`).limit(1);
      const p = data?.[0];
      if (!p) return `I couldn't find ${name}.`;
      navigate(a.type === "message" ? `/messages?to=${p.user_id}` : `/profile/${p.user_id}`); return null;
    }
    case "music": {
      const M = await import("@/services/MusicEngine");
      switch (a.cmd) {
        case "pause": if (!M.getMusicState().paused) M.toggleMusic(); return null;
        case "resume": if (M.getMusicState().paused && M.getMusicState().track) M.toggleMusic(); else if (!M.getMusicState().track) return runAction({ type: "music", cmd: "open" }, navigate); return null;
        case "next": M.nextTrack(); return null;
        case "prev": M.prevTrack(); return null;
        case "stop": M.stopMusic(); return null;
        default:
          if (window.location.pathname !== "/") { navigate("/"); setTimeout(() => window.dispatchEvent(new Event("prime:openMusic")), 600); }
          else window.dispatchEvent(new Event("prime:openMusic"));
          return null;
      }
    }
    case "play": {
      const q = String(a.query ?? "").trim().slice(0, 80);
      if (!q) return runAction({ type: "music", cmd: "resume" }, navigate);
      const M = await import("@/services/MusicEngine");
      let title = q, artist = "", artwork: string | null = null, key: string | undefined;
      try {
        const { data } = await supabase.functions.invoke("spotify-search", { body: { q, limit: 1 } });
        const t = data?.tracks?.[0];
        if (t) { title = t.title; artist = t.artist; artwork = t.artwork ?? null; key = `sp_${t.id}`; }
      } catch { /* play by name */ }
      const ok = await M.playSong(title, artist, artwork, key);
      return ok ? null : `I couldn't find a way to play ${q}.`;
    }
    case "back": navigate(-1); return null;
    case "reload": window.location.reload(); return null;
    case "scroll": window.scrollBy({ top: (a.direction === "up" ? -1 : 1) * window.innerHeight * 0.8, behavior: "smooth" }); return null;
    default: return null;
  }
}

/* ---------------- instant, on-phone understanding of spoken commands ---------------- */
const PAGE_WORDS: [string, RegExp][] = [
  ["home", /\b(home|feed|timeline|main page)\b/], ["reels", /\b(reels?|short videos?)\b/], ["messages", /\b(messages?|chats?|inbox|dms?|messenger|conversations?)\b/],
  ["notifications", /\b(notifications?|notifs?|alerts?)\b/], ["settings", /\b(settings?|preferences)\b/], ["wallet", /\b(wallet|balance|my money)\b/],
  ["sports", /\b(sports?|football|scores?|matches)\b/], ["movies", /\b(movies?|films?|cinema)\b/], ["discover", /\b(discover|explore)\b/],
  ["create", /\b(create|new post|upload|make a post)\b/], ["extreme", /\bextreme\b/], ["help", /\b(help|support)\b/], ["top", /\b(top|leaderboard)\b/],
  ["meet", /\b(meet|dating)\b/], ["random", /\brandom\b/], ["bots", /\bbots?\b/], ["crush", /\bcrush\b/], ["search", /\bsearch( page)?$/],
];
const NAV_VERB = /^(open|go|goto|take|show|launch|navigate|bring|pull|check|see|view|visit|switch|head|jump)\b/;
const FILLER = /^(?:(?:hey|hi|ok|okay|yo)\s+)?(?:aurora\s+)?(?:(?:can|could|would|will) you\s+)?(?:please\s+)?(?:just\s+)?(?:i (?:want|wanna|need|would like) to\s+|i'd like to\s+|let's\s+|lets\s+)?/;

export type Intent = { action: AuroraAction; say: string; stop?: undefined } | { stop: true; action?: undefined; say?: undefined };

/** Maps what the user said to an app action without asking the AI. Returns null when it isn't a clear command. */
export function parseIntent(raw: string): Intent | null {
  let t = raw.toLowerCase().replace(/[“”"]/g, "").replace(/[.,!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(FILLER, "").replace(/\s+(please|now|for me|thanks|thank you)$/g, "").trim();
  if (!t) return null;
  let m: RegExpMatchArray | null;

  if (/^(stop|shut up|be quiet|quiet|cancel|never ?mind)$/.test(t)) return { stop: true };
  if (/^(go back|back|previous page|return)$/.test(t)) return { action: { type: "back" }, say: "Going back." };
  if (/^(scroll|go) (down|up)( a bit| more)?$/.test(t) || /^scroll$/.test(t)) return { action: { type: "scroll", direction: /up/.test(t) ? "up" : "down" }, say: "Okay." };
  if (/^(reload|refresh)( the)?( app| page)?$/.test(t)) return { action: { type: "reload" }, say: "Refreshing." };

  // music controls
  if (/^(pause|stop|mute)( the| my)?( music| song| track| playing)?$/.test(t) && !/^mute$/.test(t)) return { action: { type: "music", cmd: "pause" }, say: "Paused." };
  if (/^(resume|continue|unpause|keep playing)( the| my)?( music| song| track)?$/.test(t)) return { action: { type: "music", cmd: "resume" }, say: "Resuming." };
  if (/^(next|skip|play next|next song|next track|skip song|skip this)( song| track| the song)?$/.test(t)) return { action: { type: "music", cmd: "next" }, say: "Next song." };
  if (/^(previous|prev|play previous|last song|previous song|go back a song)( song| track)?$/.test(t)) return { action: { type: "music", cmd: "prev" }, say: "Previous song." };
  if ((m = t.match(/^(?:play|put on|i want to hear|i want to listen to|listen to|start playing)\s+(.+)$/))) {
    const q = m[1].replace(/^(?:me |some |the song |song |a song called |a song )/, "").replace(/ on (?:music|primegram|spotify)$/, "").trim();
    if (!q || /^(music|songs?|something|anything|some music|my music|a song|some songs)$/.test(q)) return { action: { type: "music", cmd: "resume" }, say: "Playing your music." };
    return { action: { type: "play", query: q }, say: `Playing ${q}.` };
  }
  if (/^(open|show|go to|bring up|launch)( the| my)?( music| music hub| music player| player| songs| playlist)( page| app| hub)?$/.test(t) || /^(music|my music)$/.test(t)) return { action: { type: "music", cmd: "open" }, say: "Opening your music." };

  // people
  if (/^(?:open|show|view|go to|check|see|visit)\s+(?:my|my own|me|own)\s+(?:own\s+)?profile$|^(?:my|me)\s+profile$|^profile$/.test(t)) return { action: { type: "navigate", page: "profile" }, say: "Opening your profile." };
  if ((m = t.match(/^(?:open|show|view|go to|check|see|visit|find)\s+(?:@)?([a-z0-9_. ]+?)(?:'s| s)?\s+profile$/)) || (m = t.match(/^(?:open|show|view|go to|check|see|visit|find)\s+(?:the\s+)?profile\s+(?:of|for)\s+(?:@)?([a-z0-9_. ]+)$/))) {
    const n = m[1].trim(); if (!/^(my|me|the|your|own)$/.test(n)) return { action: { type: "profile", username: n }, say: `Opening ${n}'s profile.` };
  }
  if ((m = t.match(/^(?:message|text|chat with|dm|send a message to|write to|open chat with|open my chat with)\s+(?:@)?([a-z0-9_. ]+)$/))) return { action: { type: "message", username: m[1].trim() }, say: `Opening your chat with ${m[1].trim()}.` };
  if ((m = t.match(/^(?:search|look up|google|find)(?: for)?\s+(.+)$/))) return { action: { type: "search", query: m[1] }, say: `Searching for ${m[1]}.` };

  // pages: "open messages", "take me to the reels", "check my notifications", or just "settings"
  const wordCount = t.split(" ").length;
  if (NAV_VERB.test(t) || wordCount <= 2) {
    const rest = t.replace(NAV_VERB, "").trim().replace(/^(me )?(to |on )?(the |my |a )?/, "").replace(/ (page|tab|screen|section|app)$/, "").trim();
    if (rest === "profile") return { action: { type: "navigate", page: "profile" }, say: "Opening your profile." };
    for (const [page, re] of PAGE_WORDS) if (re.test(rest) && rest.split(" ").length <= 3) return { action: { type: "navigate", page }, say: page === "home" ? "Going home." : `Opening ${page}.` };
  }
  return null;
}
