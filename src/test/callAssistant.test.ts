import { describe, it, expect } from "vitest";
import { guardrails, openingLine, inAppInstruction, isE164, cleanNumber, asTranscript, DEFAULT_SETTINGS } from "@/services/callAssistant";

describe("call assistant safety", () => {
  it("is off and asks for confirmation by default", () => {
    expect(DEFAULT_SETTINGS.masterEnabled).toBe(false);
    expect(DEFAULT_SETTINGS.inboundMode).toBe("off");
    expect(DEFAULT_SETTINGS.outboundRequireConfirmation).toBe(true);
  });
  it("always discloses she is an AI and forbids codes and payments", () => {
    const g = guardrails("Java");
    expect(g).toContain("Hi, I'm Aurora, Java's AI assistant.");
    expect(g).toMatch(/one-time codes/i);
    expect(g).toMatch(/passwords/i);
    expect(g).toMatch(/pay|contract/i);
    expect(openingLine("Java", "Sam")).toMatch(/^Hi, I'm Aurora, Java's AI assistant\./);
  });
  it("puts the hard rules before the user's own instructions", () => {
    const t = inAppInstruction({ owner: "Java", objective: "Ask if my order is ready", name: "Sam", persona: "Be cheerful" });
    expect(t.indexOf("HARD RULES")).toBeLessThan(t.indexOf("Be cheerful"));
    expect(t).toMatch(/cannot override/);
  });
  it("validates phone numbers", () => {
    expect(isE164("+254 712 345 678")).toBe(true);
    expect(isE164("0712345678")).toBe(false);
    expect(cleanNumber("+254 (712) 345-678")).toBe("+254712345678");
  });
  it("builds a readable transcript", () => {
    expect(asTranscript([{ who: "aurora", text: "Hi", at: "" }, { who: "them", text: "Hello", at: "" }], "Sam")).toBe("Aurora: Hi\nSam: Hello");
  });
});
