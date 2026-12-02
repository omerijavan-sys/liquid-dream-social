import { describe, it, expect } from "vitest";
import { spokenText } from "@/lib/auroraSpeech";

describe("spokenText", () => {
  it("speaks times, money and degrees naturally", () => {
    expect(spokenText("Meet at 10:30 AM")).toBe("Meet at ten thirty A M");
    expect(spokenText("It's 7:05 pm")).toBe("It's seven oh five P M");
    expect(spokenText("That costs KES 500")).toBe("That costs 500 shillings");
    expect(spokenText("It's 24°C outside")).toBe("It's 24 degrees outside");
  });
  it("never reads markdown, links or emoji aloud", () => {
    const out = spokenText("**Sure** — here's the link https://x.co/a `code` 😀\n- one\n- two");
    expect(out).not.toMatch(/[*#`]|https?:|😀/);
  });
});
