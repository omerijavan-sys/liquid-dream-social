/**
 * True inside the Google Play copy of the Android app (its WebView adds "PrimegramPlay" to the user agent, see
 * capacitor.config.ts). Google Play does not allow other payment systems for digital items, downloading APKs,
 * or several of the permissions the direct build uses, so those features are hidden there.
 */
export const isPlayBuild = () => typeof navigator !== "undefined" && /PrimegramPlay/.test(navigator.userAgent);

export const PLAY_UNAVAILABLE = "This isn't available in this version of the app.";
