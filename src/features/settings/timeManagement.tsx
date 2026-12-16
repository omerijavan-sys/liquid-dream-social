import { useEffect } from "react";
import { toast } from "sonner";
import { readPreference, savePreference } from "@/utils/preferences";
import { applyTeenTimeLimits } from "@/features/teen/teen";

/**
 * Time management, like Instagram's: counts the time the app is in the foreground on this device,
 * reminds you at your daily limit, nudges you to take a break, and marks quiet hours.
 */
export const TIME_PREFS_KEY = "time-management";
export type TimePrefs = {
  dailyLimit: number; // minutes, 0 = off
  quietOn: boolean;
  quietFrom: string; // "HH:MM"
  quietTo: string;
  breakReminder: boolean;
  usage: Record<string, number>; // seconds per YYYY-MM-DD
  remindedOn?: string;
};
const DEFAULTS: TimePrefs = { dailyLimit: 0, quietOn: false, quietFrom: "22:00", quietTo: "07:00", breakReminder: false, usage: {} };

/** What this person saved themselves. */
export const readRawTimePrefs = (): TimePrefs => ({ ...DEFAULTS, ...readPreference<Partial<TimePrefs>>(TIME_PREFS_KEY, {}) });
/** What applies: their own settings, tightened by a parent's limits on a teen account. */
export const readTimePrefs = (): TimePrefs => applyTeenTimeLimits(readRawTimePrefs());
const today = () => new Date().toISOString().slice(0, 10);
export const todayMinutes = () => Math.round((readTimePrefs().usage[today()] ?? 0) / 60);

const toMinutes = (hhmm: string) => { const [h, m] = hhmm.split(":").map(Number); return (h || 0) * 60 + (m || 0); };
/** True during quiet hours (the range may cross midnight). Other parts of the app can check this before alerting. */
export const inQuietHours = (prefs = readTimePrefs(), now = new Date()) => {
  if (!prefs.quietOn) return false;
  const n = now.getHours() * 60 + now.getMinutes();
  const from = toMinutes(prefs.quietFrom); const to = toMinutes(prefs.quietTo);
  return from <= to ? n >= from && n < to : n >= from || n < to;
};

const TICK = 30; // seconds

/** Mounted once for the whole app. Nothing leaves the device. */
export const TimeManagementWatcher = () => {
  useEffect(() => {
    let streak = 0;
    if (inQuietHours()) toast("Quiet mode is on", { description: "Notifications are muted until your quiet hours end." });
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") { streak = 0; return; }
      const raw = readRawTimePrefs();
      const prefs = readTimePrefs();
      const day = today();
      const used = (prefs.usage[day] ?? 0) + TICK;
      // Keep two weeks of history.
      const usage = Object.fromEntries(Object.entries({ ...prefs.usage, [day]: used }).sort().slice(-14));
      let remindedOn = prefs.remindedOn;
      if (prefs.dailyLimit > 0 && used >= prefs.dailyLimit * 60 && remindedOn !== day) {
        remindedOn = day;
        toast("You've reached your daily limit", { description: `You've spent ${prefs.dailyLimit} minutes on Primegram today. Time for a break?`, duration: 10000 });
      }
      savePreference(TIME_PREFS_KEY, { ...raw, usage, remindedOn }); // never save a parent's limits as the teen's own choice
      streak += TICK;
      if (prefs.breakReminder && streak >= 20 * 60) {
        streak = 0;
        toast("Take a break?", { description: "You've been scrolling for 20 minutes.", duration: 8000 });
      }
    }, TICK * 1000);
    return () => window.clearInterval(timer);
  }, []);
  return null;
};
