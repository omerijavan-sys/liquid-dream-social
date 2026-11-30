/** The Android app's side of sharing: see ShareInboxPlugin.java. */
import { Capacitor, registerPlugin } from "@capacitor/core";

interface ShareInboxPlugin {
  take(): Promise<{ text?: string; title?: string; path?: string; name?: string; mime?: string; problem?: string }>;
  stageStart(o: { name: string }): Promise<void>;
  stageAppend(o: { data: string }): Promise<void>;
  openStudio(): Promise<{ opened: boolean }>;
}

export const ShareInbox = registerPlugin<ShareInboxPlugin>("ShareInbox");

export const inAndroidApp = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
/** False in app installs from before this feature: they need the new APK. */
export const shareInboxAvailable = () => inAndroidApp() && Capacitor.isPluginAvailable("ShareInbox");
