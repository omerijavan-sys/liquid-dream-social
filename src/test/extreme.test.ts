import { describe, it, expect } from "vitest";
import { BOOSTS, tipNet, tipFee, TIP_MIN, CRUSH_REVEAL_PRICE } from "@/lib/extreme";
import { TIERS, ICONS_PLAN } from "@/lib/premium";
import { toCoins, coinsToKes, formatCoins } from "@/lib/coins";
describe("extreme pricing", () => {
  it("boost prices", () => expect(BOOSTS.map(b => [b.price, b.views])).toEqual([[30,300],[100,1500],[300,5000]]));
  it("premium tiers and app icons", () => {
    expect(TIERS.map(t => [t.id, t.price])).toEqual([["standard", 500], ["pro", 5000], ["max", 15000], ["ultra", 40000]]);
    expect(ICONS_PLAN.price).toBe(100);
  });
  it("tips: creator 45 of 50", () => { expect(tipNet(50)).toBe(45); expect(tipFee(50)).toBe(5); expect(TIP_MIN).toBe(50); });
  it("prime coins are 50 KES", () => { expect(toCoins(500)).toBe(10); expect(coinsToKes(3)).toBe(150); expect(formatCoins(50)).toBe("1 coin"); });
  it("crush reveal 30", () => expect(CRUSH_REVEAL_PRICE).toBe(30));
});
