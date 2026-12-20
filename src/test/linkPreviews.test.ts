import { describe, expect, it } from "vitest";
import { applyPreview, canonicalPath, cleanPreview, esc, isId, isKind } from "../../api/_preview";
import { deepLinkTarget } from "@/features/links/deepLinks";
import vercel from "../../vercel.json";

const SHELL = `<html><head><title>Primegram X</title>
<meta name="description" content="Old">
<meta property="og:type" content="website" />
<meta property="og:title" content="Old" />
<meta property="og:description" content="Old" />
<meta property="og:url" content="https://primegramx.co.ke/" />
<meta property="og:image" content="https://primegramx.co.ke/og-banner.png" />
<meta property="og:image:width" content="1424" />
<meta property="og:image:height" content="752" />
<meta property="og:image:alt" content="Old" />
<meta name="twitter:title" content="Old" />
<meta name="twitter:description" content="Old" />
<meta name="twitter:image" content="https://primegramx.co.ke/og-banner.png" />
</head><body></body></html>`;
const ID = "11111111-2222-3333-4444-555555555555";

describe("preview helpers", () => {
  it("validates ids and kinds", () => {
    expect(isId(ID)).toBe(true);
    expect(isId("not-an-id")).toBe(false);
    expect(isId(null)).toBe(false);
    expect(isKind("reel")).toBe(true);
    expect(isKind("story")).toBe(false);
  });
  it("keeps the address people were given", () => {
    expect(canonicalPath("post", ID)).toBe(`/post/${ID}`);
    expect(canonicalPath("reel", ID)).toBe(`/reels?r=${ID}`);
    expect(canonicalPath("profile", ID)).toBe(`/profile/${ID}`);
  });
  it("cleans what the database returns", () => {
    expect(cleanPreview(null)).toBeNull();
    expect(cleanPreview({ kind: "story", title: "x" })).toBeNull();
    expect(cleanPreview({ kind: "post", title: "   " })).toBeNull();
    const p = cleanPreview({ kind: "post", title: "Amina on Primegram X", description: "  hello\n\nworld  ", image: "http://insecure/x.png" });
    expect(p).toEqual({ kind: "post", title: "Amina on Primegram X", description: "hello world", image: null, video: null });
    expect(cleanPreview({ kind: "reel", title: "t", description: "", image: "https://cdn.example.com/a.jpg" })?.description).toBe("Open on Primegram X.");
  });
  it("puts the text and picture into the page, escaped", () => {
    const p = { kind: "post" as const, video: null, title: 'Amina "A" <b>', description: "x & y", image: "https://cdn.example.com/a.jpg?x=1&y=2" };
    const out = applyPreview(SHELL, p, `https://primegramx.co.ke/?post=${ID}`, "https://primegramx.co.ke/og-banner.png");
    expect(out).toContain("<title>Amina &quot;A&quot; &lt;b&gt;</title>");
    expect(out).toContain('<meta property="og:description" content="x &amp; y"');
    expect(out).toContain('<meta property="og:image" content="https://cdn.example.com/a.jpg?x=1&amp;y=2"');
    expect(out).toContain(`<meta property="og:url" content="https://primegramx.co.ke/?post=${ID}"`);
    expect(out).toContain('<meta name="twitter:image" content="https://cdn.example.com/a.jpg?x=1&amp;y=2"');
    expect(out).not.toContain("og:image:width");
    expect(out).not.toContain("<b>");
  });
  it("falls back to the banner when there's no picture, and survives $ in text", () => {
    const out = applyPreview(SHELL, { kind: "profile", title: "Costs $& more", description: "$1 $` $'", image: null, video: null }, "https://primegramx.co.ke/profile/x", "https://primegramx.co.ke/og-banner.png");
    expect(out).toContain('og:image" content="https://primegramx.co.ke/og-banner.png"');
    expect(out).toContain("Costs $&amp; more");
    expect(out).toContain('content="$1 $` $\'"');
    expect(esc("a&b")).toBe("a&amp;b");
  });
});

describe("Android deep links", () => {
  it("opens our post, reel, profile and invite links", () => {
    expect(deepLinkTarget(`https://primegramx.co.ke/?post=${ID}`)).toBe(`/?post=${ID}`);
    expect(deepLinkTarget(`https://www.primegramx.co.ke/reels?r=${ID}`)).toBe(`/reels?r=${ID}`);
    expect(deepLinkTarget(`https://primegramx.co.ke/profile/${ID}`)).toBe(`/profile/${ID}`);
    expect(deepLinkTarget(`https://primegramx.co.ke/post/${ID}`)).toBe(`/post/${ID}`);
    expect(deepLinkTarget("https://primegramx.co.ke/invite/ABC123")).toBe("/invite/ABC123");
    expect(deepLinkTarget("https://primegramx.co.ke/connect?app=aurora-chat")).toBe("/connect?app=aurora-chat");
  });
  it("ignores everything else", () => {
    expect(deepLinkTarget("https://evil.example.com/?post=" + ID)).toBeNull();
    expect(deepLinkTarget("https://primegramx.co.ke.evil.com/reels")).toBeNull();
    expect(deepLinkTarget("http://primegramx.co.ke/reels")).toBeNull();
    expect(deepLinkTarget("https://primegramx.co.ke/primegram.apk")).toBeNull();
    expect(deepLinkTarget("https://primegramx.co.ke/connect/extra")).toBeNull();
    expect(deepLinkTarget("https://primegramx.co.ke/api/download")).toBeNull();
    expect(deepLinkTarget("com.primegram.app://auth-callback?code=1")).toBeNull();
    expect(deepLinkTarget("nonsense")).toBeNull();
  });
});

describe("vercel rewrites", () => {
  const rw = vercel.rewrites as { source: string; destination: string; has?: unknown[] }[];
  it("sends share links to the preview page before the catch-all", () => {
    const idx = (s: string) => rw.findIndex(r => r.source === s);
    expect(idx("/")).toBeGreaterThanOrEqual(0);
    expect(idx("/")).toBeLessThan(idx("/(.*)"));
    expect(idx("/reels")).toBeLessThan(idx("/(.*)"));
    expect(idx("/profile/:userId")).toBeLessThan(idx("/(.*)"));
    expect(idx("/.well-known/assetlinks.json")).toBeLessThan(idx("/(.*)"));
    expect(rw[idx("/")].has).toBeTruthy();
  });
  it("adds video tags and app links for video posts, and ignores non-https videos", () => {
    expect(cleanPreview({ kind: "post", title: "t", video: "http://x/v.mp4" })?.video).toBeNull();
    const p = cleanPreview({ kind: "post", title: "t", image: "https://cdn.example.com/t.jpg", video: "https://cdn.example.com/v.mp4" })!;
    const out = applyPreview(SHELL, p, `https://primegramx.co.ke/post/${ID}`, "https://primegramx.co.ke/og-banner.png");
    expect(out).toContain('<meta property="og:video" content="https://cdn.example.com/v.mp4"');
    expect(out).toContain('<meta property="og:video:type" content="video/mp4"');
    expect(out).toContain('<meta property="og:type" content="video.other"');
    expect(out).toContain('<meta property="al:android:package" content="com.primegram.app"');
    expect(out.indexOf("og:video")).toBeLessThan(out.indexOf("</head>"));
    expect(applyPreview(SHELL, { ...p, video: null }, "https://x/post/1", "https://x/b.png")).not.toContain("og:video");
  });
});
