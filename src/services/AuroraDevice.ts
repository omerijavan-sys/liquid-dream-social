import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";

export interface DeviceResult { ok?: boolean; message?: string; label?: string }
interface AuroraDevicePlugin {
  openApp(o: { name: string }): Promise<DeviceResult>;
  findContact(o: { name: string }): Promise<{ found: boolean; name?: string; number?: string; denied?: boolean }>;
  call(o: { number: string }): Promise<DeviceResult>;
  sms(o: { number: string; body: string }): Promise<DeviceResult>;
  alarm(o: { hour: number; minutes: number; label?: string }): Promise<DeviceResult>;
  timer(o: { seconds: number; label?: string }): Promise<DeviceResult>;
  flashlight(o: { on: boolean }): Promise<DeviceResult>;
  volume(o: { action: string; level?: number }): Promise<DeviceResult>;
  settings(o: { page: string }): Promise<DeviceResult>;
  navigateTo(o: { query: string }): Promise<DeviceResult>;
  battery(): Promise<{ level?: number; charging?: boolean }>;
  a11yStatus(): Promise<{ enabled: boolean }>;
  consumeAssist(): Promise<{ pending: boolean; path?: string; wake?: string }>;
  closeAssistant(o?: { keepAlive?: boolean }): Promise<void>;
  /** Removes the native placeholder orb once the assistant page is on screen (older apps lack it). */
  assistantReady?(): Promise<void>;
  whatsapp(o: { number: string; body: string; send?: boolean }): Promise<DeviceResult & { sent?: boolean }>;
  pinShortcut(): Promise<DeviceResult>;
  shareFile(o: { data?: string; url?: string; name: string; mime: string; text?: string; app?: "whatsapp" | "any" }): Promise<DeviceResult & { app?: string }>;
  addTile(): Promise<DeviceResult>;
  getAlwaysListen(): Promise<{ on: boolean; running: boolean }>;
  setAlwaysListen(o: { on: boolean }): Promise<DeviceResult>;
  openPrimegram(o: { path: string }): Promise<void>;
  openAssistantSettings(): Promise<DeviceResult>;
  openA11ySettings(): Promise<DeviceResult>;
  /** Aurora's own speech recognition (newer apps): results arrive as "auroraListen" events. */
  listenStart(o: { lang?: string }): Promise<void>;
  /** Opens Google's voice-input screen and resolves with what was said ("" if cancelled). */
  googleListen(o: { lang?: string }): Promise<{ text: string }>;
  /** "Hey Aurora" while the app is open, on Aurora's own offline keyword spotter. Repeat calls are cheap. */
  wakeStart(): Promise<{ listening: boolean; downloading: boolean }>;
  wakeStop(): Promise<void>;
  /** Back to normal playback volume/routing after the mic was used. */
  audioReset(): Promise<void>;
  overlayStatus(): Promise<{ granted: boolean }>;
  overlaySettings(): Promise<void>;
  bargeStart(): Promise<void>;
  bargeStop(): Promise<void>;
  batteryStatus(): Promise<{ unrestricted: boolean }>;
  batteryRequest(): Promise<void>;
  addListener(event: "auroraBarge", fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: "auroraWake", fn: () => void): Promise<PluginListenerHandle>;
  addListener(event: "auroraWakeStatus", fn: (e: { status: string }) => void): Promise<PluginListenerHandle>;
  listenStop(): Promise<void>;
  listenCancel(): Promise<void>;
  addListener(event: "auroraListen", fn: (e: { type: "ready" | "begin" | "level" | "partial" | "final" | "error"; text?: string; code?: string; value?: number }) => void): Promise<PluginListenerHandle>;
  a11y(o: { kind: string; text?: string; direction?: string; afterMs?: number }): Promise<DeviceResult & { needsSetup?: boolean; text?: string }>;
}
export const AuroraDevice = registerPlugin<AuroraDevicePlugin>("AuroraDevice");
export const deviceAvailable = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("AuroraDevice");
