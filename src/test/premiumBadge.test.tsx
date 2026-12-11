import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import VerifiedBadge from "@/components/VerifiedBadge";
import { isActive } from "@/lib/premium";

const future = new Date(Date.now() + 5 * 86400000).toISOString();
const past = new Date(Date.now() - 86400000).toISOString();

describe("blue tick", () => {
  it("shows for active Premium only", () => {
    const { rerender, container } = render(<VerifiedBadge premiumUntil={future} />);
    expect(screen.getByRole("img", { name: "Primegram Premium Standard" })).toBeTruthy();
    rerender(<VerifiedBadge premiumUntil={past} premiumTier="max" />);
    expect(container.innerHTML).toBe("");
  });

  it("shows for admin-verified accounts and admin badges", () => {
    const { rerender } = render(<VerifiedBadge isVerified />);
    expect(screen.getByRole("img", { name: "Verified" })).toBeTruthy();
    rerender(<VerifiedBadge badge="gold" />);
    expect(screen.getByRole("img", { name: "Prime Gold" })).toBeTruthy();
    rerender(<VerifiedBadge isOfficial premiumUntil={future} />);
    expect(screen.getByRole("img", { name: "Official Primegram account" })).toBeTruthy();
  });

  it("each tier has its own tick", () => {
    const { rerender, container } = render(<VerifiedBadge premiumUntil={future} premiumTier="pro" />);
    expect(screen.getByRole("img", { name: "Primegram Premium Pro" })).toBeTruthy();
    expect(container.innerHTML).toContain("#8A8D91");
    rerender(<VerifiedBadge premiumUntil={future} premiumTier="max" />);
    expect(container.innerHTML).toContain("#E8A800");
    rerender(<VerifiedBadge premiumUntil={future} premiumTier="ultra" />);
    expect(screen.getByRole("img", { name: "Primegram Premium Ultra" })).toBeTruthy();
  });

  it("isActive checks the end date", () => {
    expect(isActive(future)).toBe(true);
    expect(isActive(past)).toBe(false);
    expect(isActive(null)).toBe(false);
  });
});
