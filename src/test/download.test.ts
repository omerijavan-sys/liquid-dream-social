import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ loading: vi.fn(() => "t1"), success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const saveDownload = vi.hoisted(() => vi.fn());
vi.mock("@/utils/saveDownload", () => ({ saveDownload, savedWhere: (w: string) => `Saved to ${w}` }));

import { DOWNLOAD_NOTICE_MS, downloadMedia, extensionFor, runDownload } from "@/utils/download";

beforeEach(() => { vi.useFakeTimers(); Object.values(toast).forEach((f) => f.mockClear()); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("runDownload", () => {
  it("shows Downloading… then hides it after 2 seconds while the save carries on", async () => {
    let finish!: (w: "gallery") => void;
    runDownload(() => new Promise((r) => { finish = r as never; }), "fail");
    expect(toast.loading).toHaveBeenCalledWith("Downloading…");
    expect(toast.dismiss).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(DOWNLOAD_NOTICE_MS);
    expect(toast.dismiss).toHaveBeenCalledWith("t1");
    expect(toast.success).not.toHaveBeenCalled(); // still saving in the background
    finish("gallery");
    await vi.advanceTimersByTimeAsync(0);
    expect(toast.success).toHaveBeenCalledWith("Saved to gallery", undefined);
  });

  it("turns the notice into the result when the save finishes quickly", async () => {
    runDownload(() => Promise.resolve("browser"), "fail");
    await vi.advanceTimersByTimeAsync(0);
    expect(toast.success).toHaveBeenCalledWith("Saved to browser", { id: "t1" });
    await vi.advanceTimersByTimeAsync(DOWNLOAD_NOTICE_MS * 2);
    expect(toast.dismiss).not.toHaveBeenCalled();
  });

  it("reports a failure, using the error text when there is one", async () => {
    runDownload(() => Promise.reject(new Error("Download failed (404)")), "fallback");
    await vi.advanceTimersByTimeAsync(0);
    expect(toast.error).toHaveBeenCalledWith("Download failed (404)", { id: "t1" });
    runDownload(() => Promise.reject("nope"), "Couldn't download this reel");
    await vi.advanceTimersByTimeAsync(0);
    expect(toast.error).toHaveBeenLastCalledWith("Couldn't download this reel", { id: "t1" });
  });
});

describe("downloadMedia", () => {
  it("saves the original file untouched", async () => {
    const blob = new Blob(["video"], { type: "video/mp4" });
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, blob: async () => blob })));
    saveDownload.mockResolvedValue("gallery");
    expect(await downloadMedia("https://cdn.test/a.mp4", "video", "primegram-reel-abc")).toBe("gallery");
    expect(saveDownload).toHaveBeenCalledWith(blob, "primegram-reel-abc.mp4");
  });

  it("fails clearly when the file can't be fetched", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 404 })));
    await expect(downloadMedia("https://cdn.test/x.mp4", "video", "x")).rejects.toThrow("Download failed (404)");
  });
});

describe("extensionFor", () => {
  it("prefers the file type, then the link, then a default", () => {
    expect(extensionFor("video/webm", "https://x/a.mp4", "video")).toBe("webm");
    expect(extensionFor("", "https://x/a.JPEG?x=1", "image")).toBe("jpg");
    expect(extensionFor("application/octet-stream", "https://x/a", "video")).toBe("mp4");
    expect(extensionFor("", "https://x/a", "image")).toBe("jpg");
  });
});
