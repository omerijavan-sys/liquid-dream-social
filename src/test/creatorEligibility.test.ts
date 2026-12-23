import { describe, expect, it } from "vitest";
import { eligibilityRows, type CreatorEligibility } from "@/components/CreatorEligibility";

const base: CreatorEligibility = {
  followers: { have: 120, need: 500 },
  account_days: { have: 12, need: 30 },
  posts: { have: 10, need: 10 },
  verified_contact: true,
  adult: false,
  not_banned: true,
  eligible: false,
};

describe("creator subscription eligibility", () => {
  it("lists the six requirements in order with progress", () => {
    const rows = eligibilityRows(base);
    expect(rows.map(r => r.key)).toEqual(["followers", "account_days", "posts", "verified_contact", "adult", "not_banned"]);
    expect(rows[0]).toMatchObject({ ok: false, detail: "120 of 500", progress: 0.24 });
    expect(rows[1]).toMatchObject({ ok: false, detail: "18 days to go" });
    expect(rows[2].ok).toBe(true);
    expect(rows[4].ok).toBe(false);
  });

  it("caps progress at full when a count is past the bar", () => {
    const rows = eligibilityRows({ ...base, followers: { have: 900, need: 500 }, account_days: { have: 31, need: 30 } });
    expect(rows[0]).toMatchObject({ ok: true, progress: 1, detail: "900 of 500" });
    expect(rows[1]).toMatchObject({ ok: true, detail: "31 days" });
  });
});
