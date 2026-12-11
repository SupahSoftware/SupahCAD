// Every command the menus, toolbar and shortcuts can run.
import type { ActionId } from "../core/hotkeys";
import { deleteSketchItems, selectedIds, toggleConstructionOf } from "../viewport/sketchInteraction";
import * as store from "./store";

export function runAction(id: ActionId) {
  const inEditor = store.screen.value === "editor";
  switch (id) {
    case "file.new":
      return void store.newDocument();
    case "file.open":
      return void store.openWithDialog();
    case "app.settings":
      store.dialog.value = { kind: "settings" };
      return;
  }
  if (!inEditor) return;
  const m = store.mode.value;
  switch (id) {
    case "file.save":
      return void store.save();
    case "file.saveAs":
      return void store.saveAs();
    case "file.export":
      return void store.exportPart();
    case "file.close":
      return void store.showLobby();
    case "edit.undo":
      return store.undo();
    case "edit.redo":
      return store.redo();
    case "edit.delete":
      if (m.kind === "sketch") return deleteSketchItems();
      return store.deleteFeatures(store.selection.value.filter((s) => s.kind === "feature").map((s) => (s as { id: string }).id));
    case "edit.rename": {
      const f = store.selection.value.find((s) => s.kind === "feature");
      if (f && f.kind === "feature") store.renamingId.value = f.id;
      else if (m.kind === "sketch") store.renamingId.value = m.sketchId;
      return;
    }
    case "tool.sketch":
      return store.startPlaceSketch();
    case "tool.line":
    case "tool.rectangle":
    case "tool.circle":
    case "tool.arc":
    case "tool.polygon":
    case "tool.dimension":
      if (m.kind !== "sketch") return store.toast("Open a sketch first (Sketch tool, or double-click one in the list)");
      return store.setSketchTool(id.slice(5) as store.SketchTool);
    case "tool.construction":
      if (m.kind !== "sketch") return;
      return toggleConstructionOf(selectedIds());
    case "sketch.done":
      return store.finishSketch();
    case "tool.extrude":
      return store.startFeatureTool("extrude");
    case "tool.fillet":
      return store.startFeatureTool("fillet");
    case "tool.chamfer":
      return store.startFeatureTool("chamfer");
    case "tool.hole":
      return store.startFeatureTool("hole");
    default:
      if (id.startsWith("view.")) store.viewportHooks.viewAction?.(id);
  }
}
