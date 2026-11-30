import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import StoreReviews from "@/features/connect/StoreReviews";
import type { StoreReview } from "@/features/connect/auroraStats";

const review = (more: Partial<StoreReview>): StoreReview => ({
  id: "r1", app: "studio", stars: 4, name: "Sample", body: "Sample words", when: "2026-11-30T09:00:00Z", hiddenBy: null, approved: false, reports: 0, attention: false, ...more,
});
const show = (props: Partial<Parameters<typeof StoreReviews>[0]>) =>
  render(<QueryClientProvider client={new QueryClient()}><StoreReviews glass="" {...props} /></QueryClientProvider>);
const rows = () => screen.getAllByRole("listitem");

describe("Prime Store reviews in the admin tab", () => {
  afterEach(cleanup);

  it("offers the choices that fit each review", async () => {
    show({ load: async () => [
      review({ id: "a", attention: true, reports: 1 }),
      review({ id: "b", hiddenBy: "reports", reports: 3, attention: true }),
      review({ id: "c", hiddenBy: "owner" }),
      review({ id: "d", name: "", app: "primegram" }),
    ] });
    await screen.findByText(/2 reported and waiting for you/);
    const names = rows().map((row) => within(row).getAllByRole("button").map((b) => b.textContent));
    expect(names).toEqual([["Keep", "Hide", "Delete"], ["Show again", "Hide", "Delete"], ["Show again", "Delete"], ["Hide", "Delete"]]);
    expect(screen.getByText("Public, 1 report")).toBeInTheDocument();
    expect(screen.getByText("Hidden after 3 reports")).toBeInTheDocument();
    expect(within(rows()[3]).getByText("Aurora user")).toBeInTheDocument();
    expect(within(rows()[3]).getByText("Primegram X")).toBeInTheDocument();
  });

  it("sends hide at once and delete only after a second tap, then reloads", async () => {
    const load = vi.fn(async () => [review({})]);
    const moderate = vi.fn(async () => {});
    show({ load, moderate });
    fireEvent.click(await screen.findByRole("button", { name: "Hide" }));
    await waitFor(() => expect(moderate).toHaveBeenCalledWith("r1", "hide"));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.getByRole("button", { name: "Delete" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(moderate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Tap again to delete" }));
    await waitFor(() => expect(moderate).toHaveBeenCalledWith("r1", "delete"));
  });

  it("says why a change failed", async () => {
    show({ load: async () => [review({})], moderate: async () => { throw new Error("That review is already gone."); } });
    fireEvent.click(await screen.findByRole("button", { name: "Hide" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That review is already gone.");
  });

  it("shows review text as text", async () => {
    const { container } = show({ load: async () => [review({ body: "<img src=x onerror=alert(1)>" })] });
    expect(await screen.findByText("<img src=x onerror=alert(1)>")).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
  });

  it("handles no reviews and a failed load", async () => {
    show({ load: async () => [] });
    expect(await screen.findByText(/No reviews yet/)).toBeInTheDocument();
    cleanup();
    show({ load: async () => { throw new Error("The apps counter isn't switched on yet."); } });
    expect(await screen.findByText("The apps counter isn't switched on yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
