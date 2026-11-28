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
