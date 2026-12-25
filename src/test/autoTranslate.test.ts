import { beforeEach, describe, expect, it, vi } from "vitest";
import { AutoTranslator, translatable } from "@/features/i18n/autoTranslate";
import { allLanguages, deviceLanguage, searchLanguages } from "@/features/i18n/languages";

const FR: Record<string, string> = { "Settings": "Paramètres", "Log out": "Se déconnecter", "Search people": "Rechercher des personnes", "Close": "Fermer", "Followers": "Abonnés" };
const tick = () => new Promise((r) => setTimeout(r, 0));

let calls: string[][];
const fetcher = vi.fn(async (_lang: string, texts: string[]) => { calls.push(texts); return Object.fromEntries(texts.map((t) => [t, FR[t] ?? t])); });
const make = () => new AutoTranslator(fetcher, () => document.body, 1);

beforeEach(() => { calls = []; fetcher.mockClear(); localStorage.clear(); document.body.innerHTML = ""; });

describe("translatable", () => {
  it("keeps real words and skips usernames, tags, links, numbers and times", () => {
    expect(translatable("Log out")).toBe(true);
    expect(translatable("Followers")).toBe(true);
    for (const s of ["@amina", "#nairobi", "https://x.co/a", "12k", "1,204", "2h", "5 min", "🔥", "a", "john_doe99", "me@x.com"]) expect(translatable(s), s).toBe(false);
  });
});

describe("AutoTranslator", () => {
  it("translates text and labels in place, keeping the spaces around them", async () => {
    document.body.innerHTML = `<button aria-label="Close"> Settings </button><input placeholder="Search people">`;
    const t = make(); t.start("fr"); await t.idle();
    expect(document.querySelector("button")!.textContent).toBe(" Paramètres ");
    expect(document.querySelector("button")!.getAttribute("aria-label")).toBe("Fermer");
    expect(document.querySelector("input")!.getAttribute("placeholder")).toBe("Rechercher des personnes");
    t.stop();
  });

  it("leaves people's own words alone", async () => {
    document.body.innerHTML = `<p translate="no">Settings are hard</p><span>@amina</span><p>Log out</p>`;
    const t = make(); t.start("fr"); await t.idle();
    expect(document.body.innerHTML).toContain("Settings are hard");
    expect(document.body.innerHTML).toContain("@amina");
    expect(document.body.innerHTML).toContain("Se déconnecter");
    expect(calls.flat()).not.toContain("Settings are hard");
    t.stop();
  });

  it("translates text that appears or changes later (as React re-renders)", async () => {
    const t = make(); t.start("fr"); await t.idle();
    const p = document.createElement("p"); p.textContent = "Followers"; document.body.appendChild(p);
    await tick(); await t.idle();
    expect(p.textContent).toBe("Abonnés");
    (p.firstChild as Text).data = "Log out";
    await tick(); await t.idle();
    expect(p.textContent).toBe("Se déconnecter");
    t.stop();
  });

  it("asks the server once per phrase, then uses what this device saved", async () => {
    document.body.innerHTML = `<p>Settings</p><p>Settings</p>`;
    const a = make(); a.start("fr"); await a.idle(); a.stop();
    expect(calls.flat()).toEqual(["Settings"]);
    document.body.innerHTML = `<p>Settings</p>`;
    const b = make(); b.start("fr"); await b.idle();
    expect(calls.length).toBe(1);            // no new request
    expect(document.body.textContent).toBe("Paramètres"); // straight from storage
    b.stop();
  });

  it("switching back to English restores the original text", async () => {
    document.body.innerHTML = `<p title="Close">Settings</p>`;
    const t = make(); t.start("fr"); await t.idle();
    expect(document.body.textContent).toBe("Paramètres");
    t.stop();
    expect(document.body.textContent).toBe("Settings");
    expect(document.querySelector("p")!.getAttribute("title")).toBe("Close");
  });

  it("does nothing in English and survives a server failure", async () => {
    document.body.innerHTML = `<p>Settings</p>`;
    const t = make(); t.start("en"); await t.idle();
    expect(fetcher).not.toHaveBeenCalled();
    const broken = new AutoTranslator(async () => { throw new Error("down"); }, () => document.body, 1);
    broken.start("fr"); await broken.idle();
    expect(document.body.textContent).toBe("Settings");
    broken.stop();
  });
});

describe("languages", () => {
  it("offers well over a hundred languages, with native names, searchable", () => {
    const all = allLanguages();
    expect(all.length).toBeGreaterThan(190);
    expect(new Set(all.map((l) => l.code)).size).toBe(all.length);
    expect(all.find((l) => l.code === "sw")?.name).toBe("Swahili");
    expect(searchLanguages("kiswahili").map((l) => l.code)).toContain("sw");
    expect(searchLanguages("fra").map((l) => l.code)).toContain("fr");
    expect(searchLanguages("ja")[0]).toBeTruthy();
  });

  it("suggests the phone's language when it is one we have", () => {
    const spy = vi.spyOn(navigator, "languages", "get").mockReturnValue(["sw-KE", "en"]);
    expect(deviceLanguage()).toBe("sw");
    spy.mockReturnValue(["zh-TW"]);
    expect(deviceLanguage()).toBe("zh-Hant");
    spy.mockRestore();
  });
});
