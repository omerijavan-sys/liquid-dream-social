import { describe, expect, it } from "vitest";
import { levelOfProfile, tierColorOfLevel, RINGS, ICON_SET_LEVEL } from "@/lib/premium";
import { accentOf } from "@/components/ProfilePerks";
import { timeAgo } from "@/utils/timeAgo";

const future = new Date(Date.now() + 86400000).toISOString();
const past = new Date(Date.now() - 86400000).toISOString();

describe("premium perks", () => {
  it("reads a profile's level from its active plan, badge or official status", () => {
    expect(levelOfProfile(null)).toBe(0);
    expect(levelOfProfile({ premium_tier: "pro", premium_until: future })).toBe(2);
    expect(levelOfProfile({ premium_tier: "ultra", premium_until: past })).toBe(0);
    expect(levelOfProfile({ is_official: true })).toBe(4);
  });
  it("only shows an accent while the plan covers it", () => {
    expect(accentOf({ profile_accent: "#ff0000" }, 1)).toBe("#ff0000");
    expect(accentOf({ profile_accent: "#ff0000" }, 0)).toBeUndefined();
    expect(accentOf({ profile_accent: "red" }, 3)).toBeUndefined();
  });
  it("keeps the Founder ring and icons for Ultra", () => {
    expect(RINGS.find(r => r.id === "founder")?.min).toBe(4);
    expect(ICON_SET_LEVEL.founder).toBe(4);
    expect(tierColorOfLevel(1)).toBe("#0866FF");
  });
  it("labels scheduled posts instead of 'just now'", () => {
    expect(timeAgo(future)).toMatch(/^Scheduled · /);
    expect(timeAgo(new Date())).toBe("just now");
  });
});
