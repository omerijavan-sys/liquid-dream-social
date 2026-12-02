import { useSyncExternalStore } from "react";

/** Data saver: no video autoplay in feeds and no preloading, so browsing costs far less mobile data. */
const KEY = "data_saver";
const subs = new Set<() => void>();
const read = (): boolean => {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "on") return true;
    if (v === "off") return false;
  } catch { /* storage blocked */ }
  // default: follow the phone's own "Data Saver" / "Lite mode" setting
  const c = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string; type?: string } }).connection;
  // also on by default over a slow (2G/3G) connection; people can still switch it off in Settings
  return !!c?.saveData || c?.effectiveType === "slow-2g" || c?.effectiveType === "2g" || c?.effectiveType === "3g";
};
export const dataSaverOn = read;
export const setDataSaver = (on: boolean) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch { /* ignore */ } subs.forEach((f) => f()); };
export const useDataSaver = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, read, () => false);
