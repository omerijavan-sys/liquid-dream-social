import { WALLPAPERS } from "@/lib/premium";

const KEY = "pg_chat_wallpaper";
const EVENT = "pg-chat-wallpaper";

/** The chat wallpaper picked on this device (Premium). */
export const getChatWallpaper = () => { try { return localStorage.getItem(KEY) || "none"; } catch { return "none"; } };
export const setChatWallpaper = (id: string) => {
  try { localStorage.setItem(KEY, id); } catch { /* private mode */ }
  window.dispatchEvent(new Event(EVENT));
};
export const chatWallpaperCss = (id: string) => WALLPAPERS.find(w => w.id === id)?.css || "";
export const onChatWallpaper = (fn: () => void) => { window.addEventListener(EVENT, fn); return () => window.removeEventListener(EVENT, fn); };
