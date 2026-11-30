/** Holds what another app shared until the New Post screen picks it up. Nothing is ever posted on its own. */
import { sharedCaption } from "./links";

export interface IncomingShare {
  text: string;
  file: File | null;
}

const KEY = "primegram:incoming-text";
/** Long enough to sign in first, short enough that old words do not reappear. */
const KEEP_MS = 15 * 60 * 1000;

let held: IncomingShare | null = null;

export function holdShare(share: IncomingShare) {
  held = share;
  try {
    // A file cannot survive a full page reload (some sign-ins do one); the words can.
    sessionStorage.setItem(KEY, JSON.stringify({ text: share.text, at: Date.now() }));
  } catch {
    /* storage blocked: the in-memory copy still works */
  }
}

function storedShare(): IncomingShare | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { text?: string; at?: number } | null;
    if (saved?.text && saved.at && Date.now() - saved.at < KEEP_MS) return { text: saved.text, file: null };
  } catch {
    /* unreadable: ignore */
  }
  return null;
}

export const hasShare = () => Boolean(held ?? storedShare());

export function takeShare(): IncomingShare | null {
  const share = held ?? storedShare();
  held = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  return share;
}

/** Must match the names used in public/sw.js. */
export const WEB_SHARE_CACHE = "primegram-share";

/** What the installed web app received from the phone's Share menu (saved by the service worker). */
export async function readWebShare(): Promise<IncomingShare | null> {
  if (typeof caches === "undefined") return null;
  try {
    const cache = await caches.open(WEB_SHARE_CACHE);
    const meta = await cache.match("/__share/meta");
    if (!meta) return null;
    const info = (await meta.json()) as { title?: string; text?: string; url?: string; name?: string; type?: string };
    const saved = await cache.match("/__share/file");
    const file = saved ? new File([await saved.blob()], info.name || "shared", { type: info.type || "" }) : null;
    await caches.delete(WEB_SHARE_CACHE);
    return { text: sharedCaption(info), file };
  } catch {
    return null;
  }
}
