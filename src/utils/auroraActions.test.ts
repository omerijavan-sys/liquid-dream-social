import { describe, expect, it } from "vitest";
import { parseIntent } from "./auroraActions";
const a = (s: string) => { const r = parseIntent(s) as { action?: { type: string; [k: string]: unknown } } | null; return r?.action ? `${r.action.type}:${r.action.page ?? r.action.query ?? r.action.username ?? r.action.cmd ?? ""}` : r ? "stop" : null; };
describe("parseIntent", () => {
  it("opens pages however they are phrased", () => {
    expect(a("Open messages.")).toBe("navigate:messages");
    expect(a("Hey Aurora, can you please take me to the reels")).toBe("navigate:reels");
    expect(a("go to my notifications")).toBe("navigate:notifications");
    expect(a("Settings")).toBe("navigate:settings");
    expect(a("check my wallet")).toBe("navigate:wallet");
    expect(a("I want to see the movies")).toBe("navigate:movies");
  });
  it("handles profiles, messages and search", () => {
    expect(a("open my profile")).toBe("navigate:profile");
    expect(a("Open John's profile.")).toBe("profile:john");
    expect(a("message mary")).toBe("message:mary");
    expect(a("search for jollof rice")).toBe("search:jollof rice");
  });
  it("controls music", () => {
    expect(a("Play Burna Boy Last Last.")).toBe("play:burna boy last last");
    expect(a("play some music")).toBe("music:resume");
    expect(a("open music")).toBe("music:open");
    expect(a("pause")).toBe("music:pause");
    expect(a("skip this song")).toBe("music:next");
  });
  it("leaves real questions for the AI", () => {
    expect(parseIntent("what's the weather like in Nairobi")).toBeNull();
    expect(parseIntent("tell me a joke")).toBeNull();
  });
});
import { findWake } from "@/lib/auroraSpeech";
describe("findWake", () => {
  it("is forgiving about how 'Hey Aurora' is heard", () => {
    expect(findWake("hey aurora")).toBe("");
    expect(findWake("Hey Laura open music")).toBe("open music");
    expect(findWake("hey arora, play burna boy")).toBe("play burna boy");
    expect(findWake("okay aurora")).toBe("");
    expect(findWake("aurora")).toBe("");
    expect(findWake("hey Ororo")).toBe("");
  });
  it("ignores normal talk", () => {
    expect(findWake("what time is it")).toBeNull();
    expect(findWake("I saw the northern lights")).toBeNull();
  });
});
describe("phone control", () => {
  const d = (s: string) => { const r = parseIntent(s) as { action?: Record<string, unknown>; confirm?: boolean } | null; return r?.action ? `${r.action.cmd}:${r.action.name ?? r.action.hour ?? r.action.seconds ?? r.action.on ?? r.action.action ?? r.action.page ?? r.action.query ?? ""}${r.confirm ? "!" : ""}` : null; };
  it("opens apps", () => { expect(d("Open WhatsApp.")).toBe("openApp:whatsapp"); expect(d("launch camera app")).toBe("openApp:camera"); expect(d("open messages")).not.toMatch(/^openApp/); });
  it("calls and texts need confirmation", () => { expect(d("call mom")).toBe("call:mom!"); expect(d("text john saying I'm on my way")).toBe("sms:john!"); });
  it("alarms and timers", () => { expect(d("set an alarm for 6:30 am")).toBe("alarm:6"); expect(d("wake me up at 7 pm")).toBe("alarm:19"); expect(d("set a timer for 10 minutes")).toBe("timer:600"); expect(d("timer 5 minutes")).toBe("timer:300"); });
  it("flashlight, volume, settings, directions, battery", () => { expect(d("turn on the flashlight")).toBe("flashlight:true"); expect(d("flashlight off")).toBe("flashlight:false"); expect(d("volume up")).toBe("volume:up"); expect(d("set volume to 40")).toBe("volume:set"); expect(d("open wifi settings")).toBe("settings:wifi"); expect(d("navigate to Nairobi Airport")).toBe("navigateTo:nairobi airport"); expect(d("what's my battery level")).toBe("battery:"); });
});
describe("PC control", () => {
  const c = (s: string) => { const r = parseIntent(s) as { action?: { type: string; cmd?: Record<string, unknown> | string }; confirm?: boolean } | null; const k = typeof r?.action?.cmd === "object" ? r.action.cmd : undefined; return k ? `${k.type}:${k.name ?? k.url ?? k.action ?? k.text ?? k.key ?? ""}${r?.confirm ? "!" : ""}` : (r?.action ? `phone:${r.action.type}` : null); };
  it("needs 'on my PC' so phone commands stay on the phone", () => { expect(c("volume up")).toBe("phone:device"); expect(c("volume up on my pc")).toBe("volume:up"); });
  it("everyday actions", () => {
    expect(c("lock my pc")).toBe("lock:");
    expect(c("Open Chrome on my PC.")).toBe("open_app:chrome");
    expect(c("open youtube on my laptop")).toBe("open_url:https://www.youtube.com");
    expect(c("take a screenshot on my computer")).toBe("screenshot:");
    expect(c("pause the music on my pc")).toBe("media:play_pause");
    expect(c("search for jollof rice on my pc")).toContain("open_url:https://www.google.com/search?q=jollof");
  });
  it("risky ones ask first", () => {
    expect(c("shut down my pc")).toBe("shutdown:!");
    expect(c("close chrome on my pc")).toBe("close_app:chrome!");
    expect(c("type hello world on my pc")).toBe("type_text:hello world!");
    expect(c("put my pc to sleep")).toBe("sleep:!");
  });
  it("understands briefing requests", () => {
    for (const q of ["good morning", "brief me", "catch me up", "what's up today"]) expect(parseIntent(q)).toMatchObject({ action: { type: "briefing" } });
  });
  it("understands phone screen control", () => {
    expect(parseIntent("tap search")).toMatchObject({ action: { type: "device", cmd: "screen", kind: "tap", text: "search" } });
    expect(parseIntent("type hello there")).toMatchObject({ action: { cmd: "screen", kind: "type", text: "hello there" } });
    expect(parseIntent("go to the home screen")).toMatchObject({ action: { cmd: "screen", kind: "home" } });
    expect(parseIntent("recent apps")).toMatchObject({ action: { cmd: "screen", kind: "recents" } });
    expect(parseIntent("what's on my screen")).toMatchObject({ action: { cmd: "screen", kind: "read" } });
    expect(parseIntent("open whatsapp and tap search then type john")).toMatchObject({ action: { cmd: "chain", app: "whatsapp", steps: [{ kind: "tap", text: "search" }, { kind: "type", text: "john" }] } });
    expect(parseIntent("press play")).not.toMatchObject({ action: { cmd: "screen" } });
  });
  it("understands reminders and WhatsApp", () => {
    expect(parseIntent("remind me to call mum in 20 minutes")).toMatchObject({ action: { cmd: "timer", seconds: 1200, label: "call mum" } });
    expect(parseIntent("remind me in an hour to drink water")).toMatchObject({ action: { cmd: "timer", seconds: 3600, label: "drink water" } });
    expect(parseIntent("remind me at 5 pm to pray")).toMatchObject({ action: { cmd: "alarm", hour: 17, minutes: 0, label: "pray" } });
    expect(parseIntent("remind me to take medicine at 8:30 am")).toMatchObject({ action: { cmd: "alarm", hour: 8, minutes: 30, label: "take medicine" } });
    expect(parseIntent("send john a whatsapp saying i'm on my way")).toMatchObject({ action: { cmd: "whatsapp", name: "john", body: "i'm on my way" }, confirm: true });
    expect(parseIntent("whatsapp mum saying good night")).toMatchObject({ action: { cmd: "whatsapp", name: "mum", body: "good night" } });
    expect(parseIntent("text mary saying hello")).toMatchObject({ action: { cmd: "sms", name: "mary" } });
  });
  it("understands AI playlist requests", () => {
    expect(parseIntent("make me a playlist for studying")).toMatchObject({ action: { type: "playlist", mood: "studying" } });
    expect(parseIntent("play some music for the gym")).toMatchObject({ action: { type: "playlist", mood: "the gym" } });
  });
});
