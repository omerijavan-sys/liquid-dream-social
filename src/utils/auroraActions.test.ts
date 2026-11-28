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
