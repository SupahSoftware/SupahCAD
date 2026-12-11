import { beforeAll, describe, expect, it } from "vitest";
import { MemoryPlatform } from "../platform/platform";
import { addRectangle } from "../sketch/edit";
import { parseDocument } from "../core/serialization";
import * as store from "./store";

const platform = new MemoryPlatform("/data");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  await store.boot(platform, {});
}, 60000);

describe("store flows", () => {
  it("boots into the lobby", () => {
    expect(store.screen.value).toBe("lobby");
  });

  it("sketches a rectangle, extrudes it, autosaves, saves, and undoes", async () => {
    await store.newDocument();
    expect(store.screen.value).toBe("editor");
    const docId = store.doc.value!.id;

    store.startPlaceSketch();
    expect(store.mode.value.kind).toBe("placeSketch");
    store.createSketchOn({ kind: "std", name: "XY" });
    expect(store.mode.value.kind).toBe("sketch");

    const sketch = store.activeSketch.value!;
    const r = addRectangle(sketch, { p: [0, 0], target: { kind: "point", id: "origin" } }, { p: [20, 10] }, "corner");
    expect(store.applySketchEdit(r.sketch)).toBe(true);
    store.finishSketch();
    expect(store.selection.value).toEqual([{ kind: "feature", id: sketch.id }]);

    // Extrude picks up the selected sketch.
    store.startFeatureTool("extrude");
    const m = store.mode.value;
    expect(m.kind === "feature" && m.draft.type === "extrude" && m.draft.sketchId).toBe(sketch.id);
    expect(store.partMesh.value).not.toBeNull(); // live preview
    store.confirmDraft();
    expect(store.doc.value!.features.map((f) => f.type)).toEqual(["sketch", "extrude"]);
    expect(store.results.value.every((x) => !x.error)).toBe(true);

    // Autosave lands in the temp folder under the document's uuid.
    await wait(450);
    const tmp = `/data/autosave/${docId}.supahcad`;
    expect(parseDocument(await platform.readText(tmp)).features).toHaveLength(2);

    // Saving moves it to the chosen file and cleans up the temp copy.
    platform.nextDialogPath = "/files/bracket";
    await store.saveAs();
    expect(store.filePath.value).toBe("/files/bracket.supahcad");
    expect(store.doc.value!.name).toBe("bracket");
    expect(await platform.fileExists(tmp)).toBe(false);

    // Undo removes the extrude and the part.
    store.undo();
    expect(store.doc.value!.features).toHaveLength(1);
    expect(store.partMesh.value).toBeNull();
    store.redo();
    expect(store.partMesh.value).not.toBeNull();

    // Back in the lobby the part is listed as saved.
    await store.showLobby();
    expect(store.lobbyItems.value.map((i) => [i.kind, i.name])).toEqual([["saved", "bracket"]]);
  });

  it("leaves sketch mode when undo removes the sketch being edited", async () => {
    await store.newDocument();
    store.createSketchOn({ kind: "std", name: "ZX" });
    expect(store.mode.value.kind).toBe("sketch");
    store.undo();
    expect(store.mode.value.kind).toBe("idle");
  });

  it("refuses an over-constrained edit and keeps the sketch", async () => {
    await store.newDocument();
    store.createSketchOn({ kind: "std", name: "XY" });
    const s = store.activeSketch.value!;
    const r = addRectangle(s, { p: [0, 0] }, { p: [10, 10] }, "corner");
    store.applySketchEdit(r.sketch);
    const before = store.activeSketch.value!;
    const line = before.entities[0].id;
    const bad = {
      ...before,
      constraints: [
        ...before.constraints,
        { id: "x", kind: "length" as const, line, value: { value: 5, unit: "mm" as const } },
        { id: "y", kind: "length" as const, line, value: { value: 7, unit: "mm" as const } },
      ],
    };
    expect(store.applySketchEdit(bad, { quiet: true })).toBe(false);
    expect(store.activeSketch.value!.constraints).toHaveLength(before.constraints.length);
  });

  it("deleting a sketch that an extrude uses asks first", async () => {
    await store.newDocument();
    store.createSketchOn({ kind: "std", name: "XY" });
    const s = store.activeSketch.value!;
    store.applySketchEdit(addRectangle(s, { p: [0, 0] }, { p: [10, 10] }, "corner").sketch);
    store.finishSketch();
    store.startFeatureTool("extrude");
    store.confirmDraft();
    store.deleteFeatures([s.id]);
    const d = store.dialog.value;
    expect(d?.kind).toBe("confirm");
    if (d?.kind === "confirm") d.onConfirm();
    expect(store.doc.value!.features.map((f) => f.type)).toEqual(["extrude"]);
    expect(store.results.value[0].error).toMatch(/sketch/);
  });
});
