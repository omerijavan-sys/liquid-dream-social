import { render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import VerifiedBadge from "@/components/VerifiedBadge";

const future = new Date(Date.now() + 30 * 86400000).toISOString();
const paths = (tier: string) => {
  const { container } = render(<VerifiedBadge isVerified premiumTier={tier} premiumUntil={future} />);
  const polys = [...container.querySelectorAll("polygon")].map((p) => p.getAttribute("fill"));
  const check = container.querySelector("path")?.getAttribute("stroke");
  return { polys, check, title: container.querySelector("[role=img]")?.getAttribute("title") };
};

describe("Premium tier ticks", () => {
  it("Pro is a plain grey tick with a white check", () => {
    expect(paths("pro")).toEqual({ polys: ["#8A8D91"], check: "#fff", title: "Primegram Premium Pro" });
  });

  it("Ultra is black with a gold check and a gold rim, so it can't be mistaken for Pro", () => {
    expect(paths("ultra")).toEqual({ polys: ["#F5C542", "#111111"], check: "#F5C542", title: "Primegram Premium Ultra" });
  });

  it("the admin-granted Founder Black badge looks the same as Ultra", () => {
    const html = renderToStaticMarkup(<VerifiedBadge badge="black" />);
    expect(html).toContain('stroke="#F5C542"');
    expect(html).toContain('fill="#111111"');
  });

  it("every tier's tick is different from the others", () => {
    const looks = ["standard", "pro", "max", "ultra"].map((t) => JSON.stringify({ ...paths(t), title: undefined }));
    // Standard Premium has no extra tick over the blue one, but must still differ from Pro, Max and Ultra.
    expect(new Set(looks).size).toBe(4);
  });
});
