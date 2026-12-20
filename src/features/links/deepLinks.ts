/** Web links the app opens itself, and where they go inside the app. */
export const APP_HOSTS = ["primegramx.co.ke", "www.primegramx.co.ke"];
const OPEN_PATHS = [/^\/$/, /^\/reels$/, /^\/post\/[0-9a-f-]{36}$/i, /^\/profile\/[0-9a-f-]{36}$/i, /^\/invite\/[A-Za-z0-9]{1,16}$/, /^\/connect$/];

/** The in-app path (with its query) for a link, or null when it isn't one of ours to open. */
export const deepLinkTarget = (raw: string): string | null => {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" || !APP_HOSTS.includes(u.hostname)) return null;
  if (!OPEN_PATHS.some(re => re.test(u.pathname))) return null;
  return `${u.pathname}${u.search}`;
};
