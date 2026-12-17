import { describe, expect, it, vi } from "vitest";
import { postUrl, statusCaption } from "@/features/shared/whatsappStatus";

const ID = "11111111-2222-3333-4444-555555555555";

describe("WhatsApp Status caption", () => {
  it("uses the exact caption format and the public post link", () => {
    expect(postUrl(ID)).toBe(`https://primegramx.co.ke/post/${ID}`);
    expect(statusCaption("amina", ID)).toBe(`▶ View on Primegram\n@amina\nhttps://primegramx.co.ke/post/${ID}`);
    expect(statusCaption("@amina", ID)).toBe(statusCaption("amina", ID));
  });
  it("leaves out the @username line when there is none", () => {
    expect(statusCaption(null, ID)).toBe(`▶ View on Primegram\nhttps://primegramx.co.ke/post/${ID}`);
  });
});

describe("shareVideoToWhatsAppStatus", () => {
  const url = "https://cdn.example.com/v.mp4";
  const setup = (o: { fetch: () => Promise<Response>; share?: boolean }) => {
    vi.resetModules();
    const share = vi.fn().mockResolvedValue(undefined);
    const open = vi.fn().mockReturnValue({});
    Object.defineProperty(navigator, "share", { value: o.share === false ? undefined : share, configurable: true });
    Object.defineProperty(navigator, "canShare", { value: o.share === false ? undefined : () => true, configurable: true });
    vi.stubGlobal("fetch", vi.fn(o.fetch));
    vi.stubGlobal("open", open);
    return { share, open };
  };
  const video = (size = 10) => new Response(new Blob([new Uint8Array(size)], { type: "video/mp4" }), { status: 200, headers: { "content-length": String(size) } });

  it("shares the mp4 file with the exact caption", async () => {
    const { share, open } = setup({ fetch: async () => video() });
    const { shareVideoToWhatsAppStatus } = await import("@/features/shared/whatsappStatus");
    await shareVideoToWhatsAppStatus({ id: ID, url, username: "amina" });
    const arg = share.mock.calls[0][0];
    expect(arg.files[0].type).toBe("video/mp4");
    expect(arg.text).toBe(`▶ View on Primegram\n@amina\nhttps://primegramx.co.ke/post/${ID}`);
    expect(open).not.toHaveBeenCalled();
  });
  it("falls back to a wa.me link with the same caption when the host blocks CORS", async () => {
    const { share, open } = setup({ fetch: async () => { throw new TypeError("Failed to fetch"); } });
    const { shareVideoToWhatsAppStatus } = await import("@/features/shared/whatsappStatus");
    await shareVideoToWhatsAppStatus({ id: ID, url, username: "amina" });
    expect(share).not.toHaveBeenCalled();
    expect(open.mock.calls[0][0]).toBe(`https://wa.me/?text=${encodeURIComponent(`▶ View on Primegram\n@amina\nhttps://primegramx.co.ke/post/${ID}`)}`);
  });
  it("falls back to the link when the video is too large or files can't be shared", async () => {
    let t = setup({ fetch: async () => new Response("x", { headers: { "content-length": String(80 * 1024 * 1024) } }) });
    let m = await import("@/features/shared/whatsappStatus");
    await m.shareVideoToWhatsAppStatus({ id: ID, url, username: "amina" });
    expect(t.open).toHaveBeenCalledTimes(1);
    t = setup({ fetch: async () => video(), share: false });
    m = await import("@/features/shared/whatsappStatus");
    await m.shareVideoToWhatsAppStatus({ id: ID, url, username: "amina" });
    expect(t.open).toHaveBeenCalledTimes(1);
  });
});
