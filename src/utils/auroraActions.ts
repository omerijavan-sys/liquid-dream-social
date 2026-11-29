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
  | { type: "briefing" }
  | { type: "playlist"; mood: string }
  | { type: "back" }
  | { type: "reload" }
  | { type: "scroll"; direction: "up" | "down" }
  | { type: "play"; query: string }
  | { type: "music"; cmd: "pause" | "resume" | "next" | "prev" | "stop" | "open" }
  | { type: "device"; cmd: "openApp"; name: string }
  | { type: "device"; cmd: "call"; name: string }
  | { type: "device"; cmd: "sms"; name: string; body: string }
  | { type: "device"; cmd: "alarm"; hour: number; minutes: number; label?: string }
  | { type: "device"; cmd: "timer"; seconds: number; label?: string }
  | { type: "device"; cmd: "whatsapp"; name: string; body: string }
  | { type: "device"; cmd: "flashlight"; on: boolean }
  | { type: "device"; cmd: "volume"; action: "up" | "down" | "max" | "mute" | "unmute" | "set"; level?: number }
  | { type: "device"; cmd: "settings"; page: string }
  | { type: "device"; cmd: "navigateTo"; query: string }
  | { type: "device"; cmd: "battery" }
  | { type: "device"; cmd: "screen"; kind: "tap" | "type" | "scroll" | "back" | "home" | "recents" | "notifications" | "quicksettings" | "lock" | "screenshot" | "read"; text?: string; direction?: "up" | "down" }
  | { type: "device"; cmd: "chain"; app: string; steps: Array<{ kind: "tap" | "type" | "scroll" | "back" | "home"; text?: string; direction?: "up" | "down" }> }
  | { type: "pc"; cmd: Record<string, unknown> };

/** Well-known sites, so "open YouTube" works in a browser (on the phone app the real app is opened instead). */
const SITES: Record<string, string> = {
  youtube: "https://www.youtube.com", gmail: "https://mail.google.com", google: "https://www.google.com", whatsapp: "https://web.whatsapp.com",
  twitter: "https://x.com", x: "https://x.com", instagram: "https://www.instagram.com", facebook: "https://www.facebook.com", tiktok: "https://www.tiktok.com",
  netflix: "https://www.netflix.com", spotify: "https://open.spotify.com", maps: "https://maps.google.com", "google maps": "https://maps.google.com",
  github: "https://github.com", linkedin: "https://www.linkedin.com", chatgpt: "https://chatgpt.com", drive: "https://drive.google.com", calendar: "https://calendar.google.com",
};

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
    case "device": return runDevice(a);
    case "pc": return runPc(a.cmd);
    case "playlist": {
      const { playAiPlaylist } = await import("@/features/aurora/aiPlaylist");
      const r = await playAiPlaylist(a.mood).catch(() => ({ count: 0, first: undefined }));
      return r.count ? `Here's a ${a.mood} playlist. Starting with ${r.first}.` : "I couldn't build that playlist right now.";
    }
    case "briefing": return (await import("./auroraBriefing")).buildBriefing().catch(() => "I couldn't put your briefing together just now.");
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

export type Intent = { action: AuroraAction; say: string; confirm?: boolean; stop?: undefined } | { stop: true; action?: undefined; say?: undefined; confirm?: undefined };

/** Maps what the user said to an app action without asking the AI. Returns null when it isn't a clear command. */
export function parseIntent(raw: string): Intent | null {
  let t = raw.toLowerCase().replace(/[“”"]/g, "").replace(/[.,!?;:]+/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(FILLER, "").replace(/\s+(please|now|for me|thanks|thank you)$/g, "").trim();
  if (!t) return null;
  let m: RegExpMatchArray | null;

  const pc = parsePc(t); if (pc) return pc;
  const ph = parsePhoneScreen(t); if (ph) return ph;
  if ((m = t.match(/^(?:make|create|build|give|play)(?: me)? (?:a |some )?(?:playlist|mix|songs|music)(?: for| to| about| of)? (.+)$/))) return { action: { type: "playlist", mood: m[1].trim() }, say: "" };
  if (/^(good (morning|afternoon|evening)|morning|brief me|my briefing|(morning |daily )?briefing|catch me up|what'?s (up|new|happening)( today)?)$/.test(t)) return { action: { type: "briefing" }, say: "" };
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

  // phone & PC control
  const num = (w: string) => ({ one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, sixty: 60 } as Record<string, number>)[w] ?? Number(w);
  const rem = parseReminder(t, num); if (rem) return rem;
  if ((m = t.match(/^(?:send (?:a |an )?whatsapp(?: message)? to|whatsapp|send)\s+(.+?)(?:\s+(?:a |an )?whatsapp(?: message)?)?\s+(?:saying|that says|that|say|with the message|the message|:)\s+(.+)$/)) && /whatsapp/.test(t))
    return { action: { type: "device", cmd: "whatsapp", name: m[1].replace(/\s+(?:a |an )?whatsapp(?: message)?$/, "").trim(), body: m[2].trim() }, say: `Sending ${m[1].replace(/\s+(?:a |an )?whatsapp(?: message)?$/, "").trim()} a WhatsApp.`, confirm: true };
  if ((m = t.match(/^(?:set (?:a |an |the )?)?timer(?: for)? (\w+)(?: and a half)? (second|seconds|minute|minutes|min|mins|hour|hours)$/)) || (m = t.match(/^(?:set (?:a |an |the )?)?(\w+)[ -](second|minute|min|hour)s? timer$/))) {
    const n = num(m[1]); if (n > 0) { const u = m[2][0]; const seconds = n * (u === "h" ? 3600 : u === "m" ? 60 : 1); return { action: { type: "device", cmd: "timer", seconds }, say: `Timer set for ${n} ${m[2].replace(/s$/, "")}${n === 1 ? "" : "s"}.` }; }
  }
  if ((m = t.match(/^(?:set (?:an |the )?alarm (?:for|at)|wake me up at|alarm (?:for|at)|wake me at)\s+(\w+)(?:[: ](\d{2}))?\s*(am|pm|a m|p m)?(?: in the (morning|evening|afternoon))?$/))) {
    let h = num(m[1]); const min = m[2] ? Number(m[2]) : 0; const mer = (m[3] || "").replace(" ", "") || (m[4] === "evening" || m[4] === "afternoon" ? "pm" : m[4] === "morning" ? "am" : "");
    if (h >= 0 && h <= 24 && min < 60) { if (mer === "pm" && h < 12) h += 12; if (mer === "am" && h === 12) h = 0; return { action: { type: "device", cmd: "alarm", hour: h, minutes: min }, say: `Alarm set for ${h % 12 || 12}${min ? ":" + String(min).padStart(2, "0") : ""} ${h >= 12 ? "PM" : "AM"}.` }; }
  }
  if ((m = t.match(/^(?:turn |switch )?(on|off)(?: the| my)? (?:flash ?light|torch|flash)$|^(?:flash ?light|torch)(?: (on|off))?$/))) { const on = (m[1] ?? m[2] ?? "on") !== "off"; return { action: { type: "device", cmd: "flashlight", on }, say: on ? "Flashlight on." : "Flashlight off." }; }
  if (/^(?:turn )?(?:the )?(?:volume|sound) up$|^(?:turn it up|louder|volume up|increase (?:the )?volume|raise (?:the )?volume)$/.test(t)) return { action: { type: "device", cmd: "volume", action: "up" }, say: "Volume up." };
  if (/^(?:turn )?(?:the )?(?:volume|sound) down$|^(?:turn it down|quieter|softer|volume down|lower (?:the )?volume|decrease (?:the )?volume)$/.test(t)) return { action: { type: "device", cmd: "volume", action: "down" }, say: "Volume down." };
  if (/^(?:max(?:imum)?|full) volume$|^volume (?:to )?(?:max|full)$/.test(t)) return { action: { type: "device", cmd: "volume", action: "max" }, say: "Volume at maximum." };
  if (/^mute(?: the)?(?: phone| sound| volume)?$/.test(t)) return { action: { type: "device", cmd: "volume", action: "mute" }, say: "Muted." };
  if (/^unmute(?: the)?(?: phone| sound| volume)?$/.test(t)) return { action: { type: "device", cmd: "volume", action: "unmute" }, say: "Unmuted." };
  if ((m = t.match(/^(?:set )?(?:the )?volume (?:to|at) (\d{1,3})(?: percent)?$/))) return { action: { type: "device", cmd: "volume", action: "set", level: Math.min(100, Number(m[1])) }, say: `Volume at ${Math.min(100, Number(m[1]))} percent.` };
  if ((m = t.match(/^(?:open |turn on |turn off |switch on |switch off |go to |show )?(?:the )?(wifi|wi fi|bluetooth|display|brightness|sound|battery|location|airplane mode|airplane|accessibility|apps)(?: settings)?$/)) && (/settings|^(?:turn|switch)/.test(t))) {
    const k = m[1].replace("wi fi", "wifi").replace("brightness", "display").replace("airplane mode", "airplane"); return { action: { type: "device", cmd: "settings", page: k }, say: `Opening ${k} settings.` };
  }
  if ((m = t.match(/^(?:navigate to|directions to|get directions to|how (?:do i|can i) get to|drive to|take me to) (.+)$/)) && /^(?:navigate|directions|get directions|how|drive)/.test(t)) return { action: { type: "device", cmd: "navigateTo", query: m[1] }, say: `Getting directions to ${m[1]}.` };
  if (/^(?:what(?:'s| is)(?: my| the)? )?battery(?: level| percentage| percent| life)?$|^how much battery(?: do i have| is left)?(?: left)?$/.test(t)) return { action: { type: "device", cmd: "battery" }, say: "" };
  if ((m = t.match(/^(?:call|phone|ring|dial)\s+(.+?)(?: on (?:my )?phone)?$/))) return { action: { type: "device", cmd: "call", name: m[1].trim() }, say: `Calling ${m[1].trim()}.`, confirm: true };
  if ((m = t.match(/^(?:text|sms|send (?:a |an )?(?:text|sms|message) to|send)\s+(.+?)\s+(?:saying|that says|that|say|with the message|the message|:)\s+(.+)$/))) return { action: { type: "device", cmd: "sms", name: m[1].trim(), body: m[2].trim() }, say: `Texting ${m[1].trim()}.`, confirm: true };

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
  // "open whatsapp", "launch camera", "start chrome": any other app on the phone (or a well-known site in a browser)
  if ((m = t.match(/^(?:open|launch|start|run)\s+(?:the\s+|my\s+)?(.+?)(?: app| application)?$/)) && m[1].split(" ").length <= 3) return { action: { type: "device", cmd: "openApp", name: m[1] }, say: `Opening ${m[1]}.` };
  return null;
}

const BLOCKED_TAP = /\b(pay|payment|buy|purchase|delete|uninstall|sign ?out|log ?out|transfer|send money|factory reset|erase|wipe)\b/i;
type Dev = typeof import("@/services/AuroraDevice")["AuroraDevice"];
async function needA11y(_D: Dev): Promise<string> {
  // Play policy: explain and get an explicit "Allow" in the app before sending the user to Accessibility settings.
  window.dispatchEvent(new Event("aurora:a11y-consent"));
  return "I need one permission first. Read the note on screen and tap Allow, switch Aurora on, then ask me again.";
}
async function runScreen(D: Dev, a: Extract<AuroraAction, { type: "device"; cmd: "screen" }>): Promise<string | null> {
  const st = await D.a11yStatus();
  if (!st.enabled) return needA11y(D);
  if (a.kind === "tap" && BLOCKED_TAP.test(a.text ?? "")) return "I won't tap that. Payments, deleting and signing out are yours to do.";
  const r = await D.a11y({ kind: a.kind, text: a.text, direction: a.direction });
  if (a.kind === "read") return r.text ? `On your screen: ${r.text}` : "I can't see any text on this screen.";
  return r.ok ? null : r.message ?? "I couldn't do that.";
}

async function runDevice(a: Extract<AuroraAction, { type: "device" }>): Promise<string | null> {
  const { AuroraDevice, deviceAvailable } = await import("@/services/AuroraDevice");
  if (!deviceAvailable()) {
    if (a.cmd === "openApp") {
      const site = SITES[a.name.toLowerCase().trim()];
      if (site) { window.open(site, "_blank", "noopener"); return null; }
      return `I can't find ${a.name} from a browser.`;
    }
    if (a.cmd === "navigateTo") { window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(a.query)}`, "_blank", "noopener"); return null; }
    return "That works in the Android app. Install the latest one and ask me again.";
  }
  const res = (r: { ok?: boolean; message?: string }) => (r.ok ? null : r.message ?? "I couldn't do that.");
  try {
    switch (a.cmd) {
      case "openApp": return res(await AuroraDevice.openApp({ name: a.name }));
      case "call":
      case "sms": {
        let number = a.name.replace(/[^\d+]/g, ""); let who = a.name;
        if (number.length < 5) {
          const c = await AuroraDevice.findContact({ name: a.name });
          if (c.denied) return "I need permission to read your contacts. Allow it and ask again.";
          if (!c.found || !c.number) return `I couldn't find ${a.name} in your contacts.`;
          number = c.number; who = c.name ?? a.name;
        }
        return a.cmd === "call" ? res(await AuroraDevice.call({ number })) : res(await AuroraDevice.sms({ number, body: a.body }));
      }
      case "alarm": return res(await AuroraDevice.alarm({ hour: a.hour, minutes: a.minutes, label: a.label }));
      case "timer": return res(await AuroraDevice.timer({ seconds: a.seconds, label: a.label }));
      case "whatsapp": {
        let number = a.name.replace(/[^\d+]/g, "");
        if (number.length < 5) {
          const c = await AuroraDevice.findContact({ name: a.name });
          if (c.denied) return "I need permission to read your contacts. Allow it and ask again.";
          if (!c.found || !c.number) return `I couldn't find ${a.name} in your contacts.`;
          number = c.number;
        }
        const r = await AuroraDevice.whatsapp({ number, body: a.body, send: true });
        if (!r.ok) return r.message ?? "I couldn't open WhatsApp.";
        return r.sent ? null : "It's ready in WhatsApp. Tap send. Switch on Aurora in Accessibility settings and I'll send them for you.";
      }
      case "flashlight": return res(await AuroraDevice.flashlight({ on: a.on }));
      case "volume": return res(await AuroraDevice.volume({ action: a.action, level: a.level }));
      case "settings": return res(await AuroraDevice.settings({ page: a.page }));
      case "navigateTo": return res(await AuroraDevice.navigateTo({ query: a.query }));
      case "screen": return runScreen(AuroraDevice, a);
      case "chain": {
        const st = await AuroraDevice.a11yStatus();
        if (!st.enabled) return needA11y(AuroraDevice);
        const r = await AuroraDevice.openApp({ name: a.app });
        if (!r.ok) return r.message ?? `I couldn't open ${a.app}.`;
        let wait = 3500;
        for (const s of a.steps) { if (s.kind === "tap" && BLOCKED_TAP.test(s.text ?? "")) return "I won't tap that. Payments, deleting and signing out are yours to do."; await AuroraDevice.a11y({ kind: s.kind, text: s.text, direction: s.direction, afterMs: wait }); wait += 2200; }
        return null;
      }
      case "battery": { const b = await AuroraDevice.battery(); return b.level == null ? "I can't read the battery." : `Your battery is at ${b.level} percent${b.charging ? " and charging" : ""}.`; }
    }
  } catch { return "Sorry, I couldn't do that on this phone."; }
  return null;
}

/* ---------------- reminders: "remind me to call mum in 20 minutes", "remind me at 5 pm to pray" ---------------- */
function parseReminder(t: string, num: (w: string) => number): Intent | null {
  if (!/^remind me\b/.test(t)) return null;
  let rest = t.replace(/^remind me\s*/, "");
  let what = "";
  let m: RegExpMatchArray | null;
  const takeWhat = (s: string) => s.replace(/^(?:to|that|about)\s+/, "").trim();
  // in N units
  if ((m = rest.match(/^(?:(.*?)\s+)?in (\w+|an?|half an?) (second|seconds|minute|minutes|min|mins|hour|hours)(?:\s+(.*))?$/))) {
    what = takeWhat(m[1] || m[4] || "");
    const n = /^(a|an)$/.test(m[2]) ? 1 : /^half/.test(m[2]) ? 0.5 : num(m[2]);
    if (!(n > 0)) return null;
    const u = m[3][0];
    const seconds = Math.round(n * (u === "h" ? 3600 : u === "m" ? 60 : 1));
    const label = what || "Reminder";
    return { action: { type: "device", cmd: "timer", seconds, label }, say: `Okay, I'll remind you${what ? ` to ${what}` : ""} in ${m[2]} ${m[3]}.` };
  }
  // at H[:MM] am/pm
  if ((m = rest.match(/^(?:(.*?)\s+)?(?:at|by) (\w+)(?:[: ](\d{2}))?\s*(am|pm|a m|p m)?(?: (?:tonight|this evening|in the evening|in the afternoon|in the morning|tomorrow(?: morning)?))?(?:\s+(.*))?$/))) {
    what = takeWhat(m[1] || m[5] || "");
    let h = num(m[2]); const min = m[3] ? Number(m[3]) : 0;
    if (!(h >= 0 && h <= 24) || min > 59) return null;
    const mer = (m[4] || "").replace(" ", "") || (/evening|tonight|afternoon/.test(rest) ? "pm" : /morning/.test(rest) ? "am" : "");
    if (mer === "pm" && h < 12) h += 12; if (mer === "am" && h === 12) h = 0;
    const label = what || "Reminder";
    return { action: { type: "device", cmd: "alarm", hour: h, minutes: min, label }, say: `Okay, I'll remind you${what ? ` to ${what}` : ""} at ${h % 12 || 12}${min ? ":" + String(min).padStart(2, "0") : ""} ${h >= 12 ? "PM" : "AM"}.` };
  }
  return null;
}

/* ---------------- driving other apps on the phone (needs the Accessibility permission) ---------------- */
type Step = { kind: "tap" | "type" | "scroll" | "back" | "home"; text?: string; direction?: "up" | "down" };
function screenStep(x: string): { step: Step; say: string } | null {
  let m: RegExpMatchArray | null;
  if (/^(?:press |tap )?back$|^press (?:the )?back(?: button)?$/.test(x) && x !== "back") return { step: { kind: "back" }, say: "Back." };
  if (/^(?:press home|(?:go to |show )?(?:the )?(?:phone )?home ?screen)$/.test(x)) return { step: { kind: "home" }, say: "Home screen." };
  if ((m = x.match(/^(?:swipe|scroll) (up|down)(?: (?:on|in) (?:the |my )?(?:phone|screen|app))?$/)) && (/swipe/.test(x) || /(?:phone|screen|app)$/.test(x)))
    return { step: { kind: "scroll", direction: (/swipe/.test(x) ? m[1] === "up" : m[1] === "down") ? "down" : "up" }, say: "Okay." };
  if ((m = x.match(/^(?:tap|click|press|select|hit|touch)(?: on)?(?: the)? (.+?)(?: button| icon| option| tab)?$/)) && !/^(?:play|pause|next|previous|stop|resume|skip)$/.test(m[1].trim())) return { step: { kind: "tap", text: m[1].trim() }, say: `Tapping ${m[1].trim()}.` };
  if ((m = x.match(/^(?:type|write|enter|input) (.+)$/))) return { step: { kind: "type", text: m[1].trim() }, say: "Typing." };
  return null;
}
function parsePhoneScreen(t: string): Intent | null {
  let m: RegExpMatchArray | null;
  const sc = (kind: Extract<AuroraAction, { cmd: "screen" }>["kind"], say: string): Intent => ({ action: { type: "device", cmd: "screen", kind }, say });
  if (/^(?:recent apps|show (?:my )?recents?|app switcher|show (?:the )?recent apps)$/.test(t)) return sc("recents", "Recent apps.");
  if (/^(?:pull down (?:the )?notifications?|(?:show|open) (?:the )?notification (?:shade|panel|drawer)|notification (?:shade|panel|drawer))$/.test(t)) return sc("notifications", "Notifications.");
  if (/^(?:(?:open|show) )?quick settings$/.test(t)) return sc("quicksettings", "Quick settings.");
  if (/^(?:lock (?:the |my )?phone|lock (?:the )?screen)$/.test(t)) return sc("lock", "Locking.");
  if (/^(?:take (?:a )?screenshot|screenshot)$/.test(t)) return sc("screenshot", "Screenshot.");
  if (/^(?:what(?:'s| is) on (?:my |the )?screen|read (?:the |my |this )?screen|read this(?: screen)?)$/.test(t)) return sc("read", "");
  // "open whatsapp and tap search", "open chrome then type hello"
  if ((m = t.match(/^(?:open|launch|start)\s+(?:the\s+)?(.+?)\s+(?:and then|and|then)\s+(.+)$/))) {
    const steps: Step[] = []; let ok = true;
    for (const part of m[2].split(/\s+(?:and then|then)\s+/)) { const s = screenStep(part.trim()); if (!s) { ok = false; break; } steps.push(s.step); }
    if (ok && steps.length) return { action: { type: "device", cmd: "chain", app: m[1].trim(), steps }, say: `Opening ${m[1].trim()}.` };
  }
  const one = screenStep(t);
  if (one) return { action: { type: "device", cmd: "screen", ...one.step }, say: one.say };
  return null;
}

/* ---------------- operating the user's Windows PC (through the Aurora PC helper) ---------------- */
const PC_SCOPE = /\s*\b(?:on|to|from|in|at) (?:my |the |this )?(?:pc|computer|laptop|desktop|windows)\b\s*|\s*\bmy (?:pc|computer|laptop)\b\s*/;
function parsePc(t: string): Intent | null {
  const scoped = PC_SCOPE.test(t) || /^(?:pc|computer|laptop)\s/.test(t);
  if (!scoped) return null;
  const x = t.replace(PC_SCOPE, " ").replace(/^(?:pc|computer|laptop)\s+/, "").replace(/\s+/g, " ").trim();
  const go = (cmd: Record<string, unknown>, say: string, confirm = false): Intent => ({ action: { type: "pc", cmd }, say, confirm });
  let m: RegExpMatchArray | null;
  if (/\bcancel (?:the )?(?:shut ?down|restart|reboot)\b/.test(x)) return go({ type: "cancel_shutdown" }, "Cancelling the shutdown.");
  if (/\block\b/.test(x)) return go({ type: "lock" }, "Locking your PC.");
  if (/\b(?:restart|reboot)\b/.test(x)) return go({ type: "restart" }, "Restart your PC", true);
  if (/\b(?:shut ?down|turn off|power off|switch off)\b/.test(x)) return go({ type: "shutdown" }, "Shut down your PC", true);
  if (/\bsleep\b/.test(x)) return go({ type: "sleep" }, "Put your PC to sleep", true);
  if (/screen ?shot|capture (?:the )?screen/.test(x)) return go({ type: "screenshot" }, "Taking a screenshot.");
  if (/^(?:show (?:the )?desktop|minimi[sz]e (?:all|everything)|go to (?:the )?desktop)$/.test(x)) return go({ type: "desktop" }, "Showing the desktop.");
  if ((m = x.match(/^(?:set )?(?:the )?volume (?:to |at )?(\d{1,3})(?: percent)?$/))) return go({ type: "volume", action: "set", level: Math.min(100, Number(m[1])) }, `Volume at ${m[1]} percent.`);
  if (/^(?:volume up|turn (?:it |the volume )?up|louder|raise (?:the )?volume)$/.test(x)) return go({ type: "volume", action: "up" }, "Volume up.");
  if (/^(?:volume down|turn (?:it |the volume )?down|quieter|lower (?:the )?volume)$/.test(x)) return go({ type: "volume", action: "down" }, "Volume down.");
  if (/^(?:mute|unmute)(?: the)?(?: sound| volume)?$/.test(x)) return go({ type: "volume", action: "mute" }, "Toggled mute.");
  if (/^(?:pause|play|resume|stop)(?: the)?(?: music| song| video| media| playback)?$/.test(x)) return go({ type: "media", action: "play_pause" }, "Done.");
  if (/^(?:next|skip)(?: the)?(?: song| track| video)?$/.test(x)) return go({ type: "media", action: "next" }, "Next.");
  if (/^(?:previous|prev|last)(?: the)?(?: song| track)?$/.test(x)) return go({ type: "media", action: "prev" }, "Previous.");
  if ((m = x.match(/^press (enter|escape|tab|space|refresh)$/))) return go({ type: "key", key: m[1] }, "Done.");
  if (/^(?:refresh|reload)(?: the)?(?: page)?$/.test(x)) return go({ type: "key", key: "refresh" }, "Refreshing.");
  if ((m = x.match(/^close (?:the )?(.+?)(?: app| window)?$/))) return go({ type: "close_app", name: m[1] }, `Close ${m[1]} on your PC`, true);
  if ((m = x.match(/^type (.+)$/))) return go({ type: "type_text", text: m[1] }, `Type "${m[1]}" on your PC`, true);
  if ((m = x.match(/^(?:play|watch|search youtube for|search on youtube for) (.+?)(?: on youtube)?$/)) && (/youtube/.test(t) || /^search youtube/.test(x))) return go({ type: "open_url", url: `https://www.youtube.com/results?search_query=${encodeURIComponent(m[1])}` }, `Searching YouTube for ${m[1]}.`);
  if ((m = x.match(/^(?:search|google|look up)(?: for)? (.+)$/))) return go({ type: "open_url", url: `https://www.google.com/search?q=${encodeURIComponent(m[1])}` }, `Searching for ${m[1]}.`);
  if ((m = x.match(/^(?:open|launch|start|run|go to) (?:the |my )?(.+?)(?: app| website| site)?$/))) {
    const n = m[1].trim(); const site = SITES[n];
    if (site) return go({ type: "open_url", url: site }, `Opening ${n} on your PC.`);
    return go({ type: "open_app", name: n }, `Opening ${n} on your PC.`);
  }
  return null;
}

async function runPc(cmd: Record<string, unknown>): Promise<string | null> {
  const { supabase } = await import("@/integrations/supabase/client");
  const db = supabase as unknown as { from: (t: string) => any };
  const { data: devs } = await db.from("aurora_devices").select("id,name,last_seen").order("last_seen", { ascending: false, nullsFirst: false }).limit(1);
  const dev = devs?.[0];
  if (!dev) return "No PC is connected yet. Open Settings, then Connect my PC.";
  if (!dev.last_seen || Date.now() - new Date(dev.last_seen).getTime() > 90_000) return "Your PC looks offline. Start the Aurora helper on it and try again.";
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return "Please sign in first.";
  const { data: row, error } = await db.from("aurora_commands").insert({ user_id: u.user.id, device_id: dev.id, cmd }).select("id").single();
  if (error || !row) return "I couldn't send that to your PC.";
  for (let i = 0; i < 14; i++) {
    await new Promise((r) => setTimeout(r, 700));
    const { data: r } = await db.from("aurora_commands").select("status,result").eq("id", row.id).maybeSingle();
    if (r?.status === "done") return null;
    if (r?.status === "error") return r.result || "Your PC couldn't do that.";
  }
  return "I sent it to your PC, but it hasn't confirmed yet.";
}
