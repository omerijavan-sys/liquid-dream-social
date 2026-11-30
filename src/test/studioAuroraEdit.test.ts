import { describe, expect, it } from "vitest";
import { LIMITS, readOperation, readPlan, readProject, readRequest } from "../../supabase/functions/studio-aurora-edit/plan";

const sent = {
  aspect: "9:16", videoVolume: 1,
  clips: [{ id: "c1", from: 0, to: 4, speed: 1, sourceSeconds: 10 }, { id: "c2", from: 4, to: 9.5, speed: 1, sourceSeconds: 5.5 }],
  texts: [{ id: "t1", text: "Hello", from: 0, to: 2 }],
  music: { title: "A song", volume: 0.8, bpm: 104 },
};
const project = readProject(sent)!;
const quiet = readProject({ ...sent, music: null })!;

describe("what Studio sends", () => {
  it("is read, with the length taken from the clips", () => {
    expect(project.seconds).toBe(9.5);
    expect(project.clips).toHaveLength(2);
    expect(project.music?.bpm).toBe(104);
    expect(readProject({ ...sent, seconds: 999 })?.seconds).toBe(9.5);
  });

  it("is refused when it isn't a project", () => {
    const many = Array.from({ length: LIMITS.clips + 1 }, (_, i) => ({ id: `c${i + 1}`, from: i, to: i + 1, speed: 1, sourceSeconds: 1 }));
    for (const bad of [null, 5, [], {}, { clips: [] }, { clips: many }, { clips: [{ id: "x", from: 0, to: 1, speed: 1, sourceSeconds: 1 }] }, { clips: [{ id: "c1", from: 1, to: 1, speed: 1, sourceSeconds: 1 }] }, { ...sent, texts: [{ id: "c1" }] }]) {
      expect(readProject(bad)).toBeNull();
    }
  });

  it("keeps nothing it wasn't asked for, and cuts long words short", () => {
    const read = readProject({ ...sent, secret: "x", texts: [{ id: "t1", text: `a\nb ${"z".repeat(500)}`, from: 0, to: 1, path: "/sdcard/x" }] })!;
    expect(JSON.stringify(read)).not.toContain("sdcard");
    expect(JSON.stringify(read)).not.toContain("secret");
    expect(read.texts[0].text).toHaveLength(LIMITS.words);
    expect(read.texts[0].text).not.toContain("\n");
    expect(readRequest("   ")).toBeNull();
    expect(readRequest(7)).toBeNull();
    expect(readRequest("x".repeat(900))).toHaveLength(LIMITS.request);
  });
});

describe("what Aurora may answer", () => {
  it("keeps good operations", () => {
    const raw = 'Sure!\n```json\n{"reply":"Cut {the start} and added a title.","operations":[{"do":"cut","from":0,"to":1},{"do":"title","text":"Kisumu","from":0,"to":3,"position":"TOP","style":"neon","motion":"pop","color":"#ffcc00"},{"do":"speed","clip":"c2","speed":0.5},{"do":"order","clips":["c2","c1"]},{"do":"cutToBeat"},{"do":"removeText","text":"t1"},{"do":"videoVolume","volume":0.2},{"do":"music","fadeOut":2},{"do":"remove","clip":"c1"}]}\n```';
    const plan = readPlan(raw, project)!;
    expect(plan.reply).toBe("Cut {the start} and added a title.");
    expect(plan.operations.map((o) => o.do)).toEqual(["cut", "title", "speed", "order", "cutToBeat", "removeText", "videoVolume", "music", "remove"]);
    expect(plan.operations[1]).toEqual({ do: "title", text: "Kisumu", from: 0, to: 3, position: "top", style: "NEON", motion: "POP", color: "#FFCC00" });
    expect(plan.operations[7]).toEqual({ do: "music", fadeOut: 2 });
  });

  it("keeps numbers inside what Studio allows", () => {
    expect(readOperation({ do: "cut", from: -5, to: 400 }, project)).toEqual({ do: "cut", from: 0, to: 9.5 });
    expect(readOperation({ do: "speed", clip: "c1", speed: 40 }, project)).toEqual({ do: "speed", clip: "c1", speed: 4 });
    expect(readOperation({ do: "videoVolume", volume: 9 }, project)).toEqual({ do: "videoVolume", volume: 1 });
    expect(readOperation({ do: "title", text: "Hi", from: -1, to: -4, color: "red; x", style: "comic" }, project))
      .toMatchObject({ from: 0, to: 0.5, color: "#FFFFFF", style: "BOLD", position: "bottom", motion: "FADE" });
  });

  it("drops what makes no sense", () => {
    const bad = [
      null, "cut", { do: "delete_everything" }, { do: "cut", from: 3, to: 3 }, { do: "cut", from: "0", to: 2 },
      { do: "remove", clip: "c9" }, { do: "speed", clip: "c1", speed: 0 }, { do: "speed", clip: "c1", speed: NaN },
      { do: "order", clips: ["c1", "c1"] }, { do: "title", text: "  " }, { do: "removeText", text: "t5" }, { do: "music" },
    ];
    for (const o of bad) expect(readOperation(o, project)).toBeNull();
    expect(readOperation({ do: "cutToBeat" }, quiet)).toBeNull();
    expect(readOperation({ do: "music", volume: 1 }, quiet)).toBeNull();
  });

  it("limits how much one answer can do", () => {
    const operations = Array.from({ length: 100 }, () => ({ do: "videoVolume", volume: 0.5 }));
    expect(readPlan(JSON.stringify({ reply: "ok", operations }), project)!.operations).toHaveLength(LIMITS.operations);
  });

  it("allows an answer with nothing to change, and refuses answers in the wrong shape", () => {
    expect(readPlan('{"reply":"I can\'t see your video.","operations":[]}', project)).toEqual({ reply: "I can't see your video.", operations: [] });
    expect(readPlan('{"operations":[]}', project)?.reply).toBe("I couldn't find a change to make for that.");
    for (const raw of ["", "I trimmed it!", "{", '{"reply":"x"}', '{"operations":"cut"}', "[1,2]"]) expect(readPlan(raw, project)).toBeNull();
  });
});
