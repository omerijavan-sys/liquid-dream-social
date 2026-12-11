import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { formatCount, ReelCaption } from "@/features/reels/ReelBits";

describe("reel helpers", () => {
  it("formats counts like Instagram", () => {
    expect(formatCount(undefined)).toBe("0");
    expect(formatCount(999)).toBe("999");
    expect(formatCount(1234)).toBe("1.2K");
    expect(formatCount(15000)).toBe("15K");
    expect(formatCount(250000)).toBe("250K");
    expect(formatCount(2_500_000)).toBe("2.5M");
  });

  it("clamps long captions behind 'more' and expands on tap", () => {
    const long = "A long caption ".repeat(10) + "#sunset";
    render(<MemoryRouter><ReelCaption text={long} /></MemoryRouter>);
    const more = screen.getByRole("button", { name: "more" });
    fireEvent.click(more);
    expect(screen.getByRole("button", { name: "less" })).toBeTruthy();
    expect(screen.getByText("#sunset")).toBeTruthy();
  });

  it("shows short captions without 'more'", () => {
    render(<MemoryRouter><ReelCaption text="Short one" /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "more" })).toBeNull();
  });
});
