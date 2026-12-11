import { describe, it, expect } from "vitest";
import { BOOSTS, tipNet, CRUSH_REVEAL_PRICE } from "@/lib/extreme";
import { PLANS } from "@/lib/premium";
describe("extreme pricing", () => {
  it("boost prices", () => expect(BOOSTS.map(b => [b.price, b.views])).toEqual([[30,300],[100,1500],[300,5000]]));
  it("premium 500, app icons 100", () => expect([PLANS.premium.price, PLANS.icons.price]).toEqual([500, 100]));
  it("tip fee 5%", () => expect(tipNet(100)).toBe(95));
  it("crush reveal 30", () => expect(CRUSH_REVEAL_PRICE).toBe(30));
});
