import { describe, expect, it } from "vitest";
import { MemoryPlatform } from "../platform/platform";
import { createDocument } from "./model";
import { Workspace } from "./workspace";
import { parseDocument, serializeDocument } from "./serialization";
import { History } from "./history";
import { addRecent } from "./recent";
import { loadSettings } from "./settings";

async function setup() {
  const p = new MemoryPlatform("/data");
  const ws = new Workspace(p);
  await ws.init();
  return { p, ws };
}

describe("Workspace", () => {
  it("autosaves unsaved parts to the temp folder under their uuid", async () => {
    const { p, ws } = await setup();
    const doc = createDocument();
    const path = await ws.autosave(doc, null);
    expect(path).toBe(`/data/autosave/${doc.id}.supahcad`);
    expect(await p.fileExists(path)).toBe(true);
  });

  it("moves a part out of the temp folder when the user saves it", async () => {
    const { p, ws } = await setup();
    const doc = createDocument();
    const tmp = await ws.autosave(doc, null);
    const named = await ws.saveAs(doc, "/files/bracket.supahcad");
    expect(named.name).toBe("bracket");
    expect(await p.fileExists(tmp)).toBe(false);
    expect(parseDocument(await p.readText("/files/bracket.supahcad")).id).toBe(doc.id);
    // Later autosaves go to the real file.
    expect(await ws.autosave(named, "/files/bracket.supahcad")).toBe("/files/bracket.supahcad");
  });

  it("lists unsaved autosaves and saved files separately in the lobby", async () => {
    const { ws } = await setup();
    const a = createDocument();
    await ws.autosave(a, null);
    const b = await ws.saveAs(createDocument(), "/files/b.supahcad");
    const items = await ws.lobby();
    expect(items.map((i) => [i.kind, i.name])).toEqual([
      ["unsaved", "Untitled part"],
      ["saved", b.name],
    ]);
  });

  it("drops saved files that no longer exist", async () => {
    const { p, ws } = await setup();
    await ws.saveAs(createDocument(), "/files/gone.supahcad");
    await p.deleteFile("/files/gone.supahcad");
    expect(await ws.lobby()).toEqual([]);
  });

  it("persists the recent list and settings", async () => {
    const { p, ws } = await setup();
    await ws.saveAs(createDocument(), "/files/x.supahcad");
    await ws.saveSettings({ ...loadSettings(null), defaultUnit: "mm", precision: 4 });
    const ws2 = new Workspace(p);
    const settings = await ws2.init();
    expect(ws2.recent.map((r) => r.path)).toEqual(["/files/x.supahcad"]);
    expect(settings.defaultUnit).toBe("mm");
    expect(settings.precision).toBe(4);
  });
});

describe("serialization", () => {
  it("round trips a document", () => {
    const doc = createDocument();
    expect(parseDocument(serializeDocument(doc))).toEqual(doc);
  });

  it("explains bad files", () => {
    expect(() => parseDocument("nope")).toThrow(/not a SupahCAD part/);
    expect(() => parseDocument('{"format":"supahcad","version":99,"id":"x","features":[]}')).toThrow(/newer/);
    expect(() =>
      parseDocument('{"format":"supahcad","version":1,"id":"x","features":[{"id":"a","name":"b","type":"warp"}]}'),
    ).toThrow(/unknown type/);
  });
});

describe("recent list", () => {
  it("dedupes paths case insensitively and caps the length", () => {
    let list = addRecent([], { path: "C:\\A.supahcad", name: "A", openedAt: "1" });
    list = addRecent(list, { path: "c:\\a.supahcad", name: "A", openedAt: "2" });
    expect(list).toHaveLength(1);
    for (let i = 0; i < 30; i++) list = addRecent(list, { path: `p${i}`, name: "n", openedAt: "t" });
    expect(list).toHaveLength(20);
  });
});

describe("History", () => {
  it("undoes and redoes", () => {
    const h = new History<number>();
    h.record(1);
    h.record(2);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBe(1);
    expect(h.undo(1)).toBeNull();
    expect(h.redo(1)).toBe(2);
  });

  it("coalesces repeated edits with the same key", () => {
    const h = new History<string>();
    h.record("a", "rename");
    h.record("ab", "rename");
    expect(h.undo("abc")).toBe("a");
    expect(h.canUndo).toBe(false);
  });

  it("drops redo after a new change", () => {
    const h = new History<number>();
    h.record(1);
    h.undo(2);
    h.record(5);
    expect(h.canRedo).toBe(false);
  });
});
