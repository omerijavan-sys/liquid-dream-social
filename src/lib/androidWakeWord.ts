import { Capacitor } from "@capacitor/core";

/**
 * window.AndroidWakeWord — switch "Hey Aurora" on or off and ask whether it is running (Android app only).
 * The always-on listener itself is the native AuroraWakeService; this is just its remote control for the web UI.
 */
export interface AndroidWakeWord {
  enable(): Promise<boolean>;
  disable(): Promise<boolean>;
  isRunning(): Promise<boolean>;
}

const isAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
const device = async () => (await import("@/services/AuroraDevice")).AuroraDevice;

export const androidWakeWord: AndroidWakeWord = {
  async enable() {
    if (!isAndroid()) return false;
    try {
      const d = await device();
      const r = await d.setAlwaysListen({ on: true });
      void import("@/lib/bargeIn").then((m) => m.askBatteryOnce());
      return !!r.ok;
    } catch { return false; }
  },
  async disable() {
    if (!isAndroid()) return false;
    try { return !!(await (await device()).setAlwaysListen({ on: false })).ok; } catch { return false; }
  },
  async isRunning() {
    if (!isAndroid()) return false;
    try { return !!(await (await device()).getAlwaysListen()).running; } catch { return false; }
  },
};

export const installAndroidWakeWord = () => { if (typeof window !== "undefined") (window as unknown as { AndroidWakeWord?: AndroidWakeWord }).AndroidWakeWord = androidWakeWord; };
