// App state and actions. Preact signals hold the state; the UI and viewport read them.
import { batch, computed, signal } from "@preact/signals";
import type { Shape3D } from "replicad";
import {
  createDocument,
  createSketch,
  dependentsOf,
  FEATURE_LABELS,
  newId,
  nextFeatureName,
  type CadDocument,
  type CameraState,
  type EdgeRef,
  type Feature,
  type Id,
  type SketchFeature,
  type SketchPlaneRef,
  type SolidFeature,
  type StdPlane,
  type Vec2,
  type Vec3,
} from "../core/model";
import { History } from "../core/history";
import type { ActionId } from "../core/hotkeys";
import type { LobbyItem } from "../core/recent";
import { FILE_EXTENSION, FileFormatError, withExtension } from "../core/serialization";
import { defaultSettings, type Settings } from "../core/settings";
import { deg, len } from "../core/units";
import { Workspace } from "../core/workspace";
import { finalShape, Rebuilder, type FeatureResult } from "../kernel/build";
import { toBinaryStl, toObj } from "../kernel/exporters";
import { meshShape, type PartMesh } from "../kernel/mesh";
import type { Platform } from "../platform/platform";
import type { ShapeMode } from "../sketch/edit";
import { SketchSolver } from "../sketch/solver";

// ---------- Types ----------

export type SketchTool = "select" | "line" | "rectangle" | "circle" | "arc" | "polygon" | "point" | "dimension";

export type Mode =
  | { kind: "idle" }
  | { kind: "placeSketch" }
  | {
      kind: "sketch";
      sketchId: Id;
      tool: SketchTool;
      shapeMode: ShapeMode;
      polygonSides: number;
      construction: boolean;
    }
  | { kind: "feature"; draft: SolidFeature; editingId: Id | null };

export type SelItem =
  | { kind: "feature"; id: Id }
  | { kind: "plane"; name: StdPlane }
  | { kind: "face"; faceId: number; point: Vec3; normal: Vec3; planar: boolean }
  | { kind: "edge"; edgeId: number; ref: EdgeRef }
  | { kind: "region"; sketchId: Id; sample: Vec2 }
  | { kind: "sk"; id: Id };

export interface MenuEntry {
  label?: string;
  icon?: string;
  shortcut?: string | null;
  danger?: boolean;
  disabled?: boolean;
  divider?: boolean;
  run?: () => void;
}

export type DialogState =
  | { kind: "settings" }
  | { kind: "about" }
  | {
      kind: "confirm";
      title: string;
      body: string;
      confirmLabel: string;
      danger?: boolean;
      onConfirm: () => void;
    };

export interface Toast {
  id: number;
  text: string;
  error?: boolean;
}

// ---------- State ----------

export const screen = signal<"loading" | "lobby" | "editor">("loading");
export const loadingText = signal("Starting SupahCAD…");
export const settings = signal<Settings>(defaultSettings());
export const doc = signal<CadDocument | null>(null);
export const filePath = signal<string | null>(null);
export const results = signal<FeatureResult[]>([]);
export const partMesh = signal<PartMesh | null>(null);
export const selection = signal<SelItem[]>([]);
export const mode = signal<Mode>({ kind: "idle" });
export const dialog = signal<DialogState | null>(null);
export const contextMenu = signal<{ x: number; y: number; items: MenuEntry[] } | null>(null);
export const toasts = signal<Toast[]>([]);
export const lobbyItems = signal<LobbyItem[]>([]);
export const renamingId = signal<Id | null>(null);
export const historyTick = signal(0);
/** Sketch status for the sketch bar. */
export const sketchDof = signal<number | null>(null);
/** Hint shown in the status bar. */
export const hint = signal("");

export const isSketching = computed(() => mode.value.kind === "sketch");

export const activeSketch = computed<SketchFeature | null>(() => {
  const m = mode.value;
  if (m.kind !== "sketch") return null;
  const f = doc.value?.features.find((x) => x.id === m.sketchId);
  return f?.type === "sketch" ? f : null;
});

/** The feature list the part is built from, with any open dialog's draft applied for preview. */
export const viewFeatures = computed<Feature[]>(() => {
  const features = doc.value?.features ?? [];
  const m = mode.value;
  if (m.kind !== "feature") return features;
  if (m.editingId) return features.map((f) => (f.id === m.editingId ? m.draft : f));
  return [...features, m.draft];
});

export const resultFor = (id: Id) => results.value.find((r) => r.featureId === id);

// ---------- Services ----------

let workspace: Workspace;
let solver: SketchSolver;
const rebuilder = new Rebuilder();
const history = new History<CadDocument>();
let currentShape: Shape3D | null = null;

export function getShape(): Shape3D | null {
  return currentShape;
}

const meshCache = new WeakMap<Shape3D, PartMesh>();

/**
 * What picks target while a fillet, chamfer or hole dialog is open: the part as it was
 * before that feature, not the preview (you pick edges that exist, not filleted ones).
 */
export const pickBase = computed<{ shape: Shape3D; mesh: PartMesh } | null>(() => {
  const m = mode.value;
  const r = results.value;
  if (m.kind !== "feature" || m.draft.type === "extrude") return null;
  const i = r.findIndex((x) => x.featureId === m.draft.id);
  if (i < 0) return null;
  const shape = finalShape(r.slice(0, i));
  if (!shape) return null;
  let mesh = meshCache.get(shape);
  if (!mesh) {
    mesh = meshShape(shape);
    meshCache.set(shape, mesh);
  }
  return { shape, mesh };
});

export function getSolver(): SketchSolver {
  return solver;
}

/** Hooks the viewport fills in. */
export const viewportHooks: {
  getCamera?: () => CameraState;
  setCamera?: (c: CameraState | undefined) => void;
  thumbnail?: () => string | undefined;
  viewAction?: (a: ActionId) => void;
  lookAtSketch?: (sketch: SketchFeature) => void;
} = {};

// ---------- Toasts ----------

let toastId = 0;
export function toast(text: string, error = false) {
  const t = { id: ++toastId, text, error };
  toasts.value = [...toasts.value, t];
  setTimeout(() => (toasts.value = toasts.value.filter((x) => x.id !== t.id)), error ? 5000 : 3000);
}

function errorMessage(e: unknown): string {
  if (e instanceof FileFormatError) return e.message;
  if (e instanceof Error) return e.message;
  return String(e);
}

// ---------- Boot ----------

export async function boot(platform: Platform, wasm: { occ?: string; gcs?: string }) {
  workspace = new Workspace(platform);
  settings.value = await workspace.init();
  applyTheme();
  loadingText.value = "Loading the geometry kernel…";
  const { initKernel } = await import("../kernel/occ");
  await Promise.all([initKernel(wasm.occ), SketchSolver.create(wasm.gcs).then((s) => (solver = s))]);
  const launch = await platform.launchFile().catch(() => null);
  if (launch) {
    await openPath(launch);
    if (doc.value) return;
  }
  await showLobby();
}

export function applyTheme() {
  if (typeof document !== "undefined") document.documentElement.className = `theme-${settings.value.theme}`;
}

export async function updateSettings(patch: Partial<Settings>) {
  settings.value = { ...settings.value, ...patch };
  applyTheme();
  await workspace.saveSettings(settings.value);
}

// ---------- Rebuild ----------

export function rebuild() {
  const features = viewFeatures.value;
  const r = rebuilder.rebuild(features);
  const shape = finalShape(r);
  batch(() => {
    results.value = r;
    if (shape !== currentShape) {
      currentShape = shape;
      try {
        partMesh.value = shape ? meshShape(shape) : null;
      } catch (e) {
        partMesh.value = null;
        toast(`Could not display the part: ${errorMessage(e)}`, true);
      }
    }
  });
}

// ---------- Document changes, undo, autosave ----------

let autosaveTimer: ReturnType<typeof setTimeout> | null = null;
/** Set by every change, cleared once it is on disk. */
let dirtySinceSave = false;
const markDirty = () => (dirtySinceSave = true);

/** Applies a change to the document: records undo, rebuilds, and schedules an autosave. */
export function commit(next: CadDocument, coalesceKey: string | null = null) {
  const prev = doc.value;
  if (prev) history.record(prev, coalesceKey);
  doc.value = { ...next, modifiedAt: new Date().toISOString() };
  historyTick.value++;
  rebuild();
  markDirty();
  scheduleAutosave();
}

export function updateFeatures(fn: (features: Feature[]) => Feature[], coalesceKey: string | null = null) {
  const d = doc.value;
  if (!d) return;
  commit({ ...d, features: fn(d.features) }, coalesceKey);
}

function scheduleAutosave() {
  if (autosaveTimer) clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => void flushAutosave(), 400);
}

export async function flushAutosave() {
  if (autosaveTimer) {
    clearTimeout(autosaveTimer);
    autosaveTimer = null;
  }
  if (!dirtySinceSave) return;
  const d = doc.value;
  if (!d) return;
  const withView: CadDocument = {
    ...d,
    camera: viewportHooks.getCamera?.() ?? d.camera,
    thumbnail: viewportHooks.thumbnail?.() ?? d.thumbnail,
  };
  try {
    await workspace.autosave(withView, filePath.value);
    dirtySinceSave = false;
  } catch (e) {
    toast(`Autosave failed: ${errorMessage(e)}`, true);
  }
}

export const canUndo = computed(() => (historyTick.value, history.canUndo));
export const canRedo = computed(() => (historyTick.value, history.canRedo));

export function undo() {
  const d = doc.value;
  if (!d) return;
  const prev = history.undo(d);
  if (!prev) return;
  leaveTransientModes();
  doc.value = prev;
  historyTick.value++;
  syncSketchMode();
  rebuild();
  markDirty();
  scheduleAutosave();
}

export function redo() {
  const d = doc.value;
  if (!d) return;
  const next = history.redo(d);
  if (!next) return;
  leaveTransientModes();
  doc.value = next;
  historyTick.value++;
  syncSketchMode();
  rebuild();
  markDirty();
  scheduleAutosave();
}

function leaveTransientModes() {
  const m = mode.value;
  if (m.kind === "feature" || m.kind === "placeSketch") mode.value = { kind: "idle" };
  if (m.kind === "sketch") selection.value = [];
}

/** After undo or redo: leave a sketch that no longer exists, and refresh the sketch status. */
function syncSketchMode() {
  const m = mode.value;
  if (m.kind !== "sketch") return;
  const s = activeSketch.value;
  if (!s) {
    mode.value = { kind: "idle" };
    sketchDof.value = null;
  } else {
    sketchDof.value = solver.solve(s).dof;
  }
}

// ---------- Files ----------

async function loadDocument(d: CadDocument, path: string | null) {
  await flushAutosave();
  history.clear();
  rebuilder.reset();
  currentShape = null;
  batch(() => {
    doc.value = d;
    filePath.value = path;
    selection.value = [];
    mode.value = { kind: "idle" };
    partMesh.value = null;
    historyTick.value++;
    screen.value = "editor";
  });
  rebuild();
  viewportHooks.setCamera?.(d.camera);
}

export async function newDocument() {
  await loadDocument(createDocument(), null);
}

export async function openPath(path: string) {
  try {
    const d = await workspace.open(path);
    await loadDocument(d, workspace.isAutosavePath(path) ? null : path);
  } catch (e) {
    toast(`Could not open the file: ${errorMessage(e)}`, true);
  }
}

const PART_FILTER = [{ name: "SupahCAD part", extensions: [FILE_EXTENSION] }];

export async function openWithDialog() {
  const path = await workspace.platform.openDialog("Open part", PART_FILTER);
  if (path) await openPath(path);
}

export async function save() {
  if (!doc.value) return;
  if (filePath.value) {
    markDirty();
    await flushAutosave();
    toast("Saved");
  } else {
    await saveAs();
  }
}

export async function saveAs() {
  const d = doc.value;
  if (!d) return;
  const picked = await workspace.platform.saveDialog("Save part", `${d.name}.${FILE_EXTENSION}`, PART_FILTER);
  if (!picked) return;
  const path = withExtension(picked, FILE_EXTENSION);
  try {
    const named = await workspace.saveAs(
      { ...d, camera: viewportHooks.getCamera?.(), thumbnail: viewportHooks.thumbnail?.() },
      path,
    );
    doc.value = { ...d, name: named.name };
    filePath.value = path;
    toast(`Saved to ${path}`);
  } catch (e) {
    toast(`Could not save: ${errorMessage(e)}`, true);
  }
}

export async function exportPart() {
  const d = doc.value;
  const shape = currentShape;
  if (!d || !shape) {
    toast("There is no solid to export yet", true);
    return;
  }
  const picked = await workspace.platform.saveDialog("Export part (millimeters)", `${d.name}.stl`, [
    { name: "STL mesh", extensions: ["stl"] },
    { name: "OBJ mesh", extensions: ["obj"] },
  ]);
  if (!picked) return;
  const isObj = picked.toLowerCase().endsWith(".obj");
  const path = isObj ? picked : withExtension(picked, "stl");
  try {
    const mesh = meshShape(shape, 0.5);
    if (isObj) await workspace.platform.writeText(path, toObj(mesh, d.name));
    else await workspace.platform.writeBytes(path, toBinaryStl(mesh, `SupahCAD ${d.name}`));
    toast(`Exported ${path}`);
  } catch (e) {
    toast(`Export failed: ${errorMessage(e)}`, true);
  }
}

export async function showLobby() {
  await flushAutosave();
  lobbyItems.value = await workspace.lobby().catch(() => []);
  batch(() => {
    screen.value = "lobby";
    doc.value = null;
    filePath.value = null;
    mode.value = { kind: "idle" };
    selection.value = [];
  });
}

export async function refreshLobby() {
  lobbyItems.value = await workspace.lobby().catch(() => []);
}

export function deleteUnsaved(item: LobbyItem) {
  dialog.value = {
    kind: "confirm",
    title: `Delete "${item.name}"?`,
    body: "This part was never saved, so it will be gone for good.",
    confirmLabel: "Delete",
    danger: true,
    onConfirm: async () => {
      await workspace.deleteAutosave(item.path);
      await refreshLobby();
    },
  };
}

export async function forgetRecent(item: LobbyItem) {
  await workspace.forgetRecent(item.path);
  await refreshLobby();
}

export function renameDocument(name: string) {
  const d = doc.value;
  if (!d || !name.trim() || name === d.name) return;
  commit({ ...d, name: name.trim() }, "doc-name");
}

// ---------- Features ----------

export function renameFeature(id: Id, name: string) {
  const n = name.trim();
  if (!n) return;
  updateFeatures((fs) => fs.map((f) => (f.id === id ? { ...f, name: n } : f)));
}

export function toggleSuppress(id: Id) {
  updateFeatures((fs) => fs.map((f) => (f.id === id ? { ...f, suppressed: !f.suppressed } : f)));
}

export function deleteFeatures(ids: Id[]) {
  const d = doc.value;
  if (!d || ids.length === 0) return;
  const doDelete = () => {
    if (mode.value.kind === "sketch" && ids.includes(mode.value.sketchId)) mode.value = { kind: "idle" };
    updateFeatures((fs) => fs.filter((f) => !ids.includes(f.id)));
    selection.value = [];
  };
  const users = ids.flatMap((id) => dependentsOf(d.features, id)).filter((f) => !ids.includes(f.id));
  if (users.length) {
    dialog.value = {
      kind: "confirm",
      title: "Delete and break features?",
      body: `${users.map((u) => u.name).join(", ")} ${users.length > 1 ? "use" : "uses"} what you are deleting and will show an error until you fix ${users.length > 1 ? "them" : "it"}.`,
      confirmLabel: "Delete anyway",
      danger: true,
      onConfirm: doDelete,
    };
  } else {
    doDelete();
  }
}

// ---------- Sketch mode ----------

export function startPlaceSketch() {
  const sel = selection.value;
  // A plane or planar face already selected: put the sketch right there.
  const plane = sel.find((s) => s.kind === "plane");
  if (plane && plane.kind === "plane") return createSketchOn({ kind: "std", name: plane.name });
  const face = sel.find((s) => s.kind === "face");
  if (face && face.kind === "face" && face.planar) return createSketchOnFace(face.point, face.normal);
  mode.value = { kind: "placeSketch" };
  selection.value = [];
}

export function createSketchOn(plane: SketchPlaneRef) {
  const d = doc.value;
  if (!d) return;
  const sketch = createSketch(d.features, plane);
  commit({ ...d, features: [...d.features, sketch] });
  enterSketch(sketch.id);
}

export async function createSketchOnFace(point: Vec3, normal: Vec3) {
  const { faceFrame } = await import("../kernel/frames");
  createSketchOn({ kind: "face", frame: faceFrame(point, normal) });
}

export function enterSketch(id: Id) {
  const f = doc.value?.features.find((x) => x.id === id);
  if (f?.type !== "sketch") return;
  batch(() => {
    mode.value = { kind: "sketch", sketchId: id, tool: "select", shapeMode: "corner", polygonSides: 6, construction: false };
    selection.value = [];
  });
  sketchDof.value = solver.solve(f).dof;
  viewportHooks.lookAtSketch?.(f);
}

export function finishSketch() {
  if (mode.value.kind !== "sketch") return;
  const id = mode.value.sketchId;
  batch(() => {
    mode.value = { kind: "idle" };
    selection.value = [{ kind: "feature", id }];
    sketchDof.value = null;
  });
}

export function setSketchTool(tool: SketchTool) {
  const m = mode.value;
  if (m.kind !== "sketch") return;
  mode.value = { ...m, tool: m.tool === tool && tool !== "select" ? "select" : tool };
}

export function setSketchOptions(patch: Partial<Extract<Mode, { kind: "sketch" }>>) {
  const m = mode.value;
  if (m.kind === "sketch") mode.value = { ...m, ...patch };
}

/**
 * Replaces the active sketch with an edited version after solving it. Returns false (and
 * leaves the sketch alone) when the edit cannot be solved.
 */
export function applySketchEdit(next: SketchFeature, opts: { solve?: boolean; coalesce?: string | null; quiet?: boolean } = {}): boolean {
  let sketch = next;
  if (opts.solve !== false) {
    const r = solver.solve(next);
    if (!r.ok) {
      if (!opts.quiet) toast("That would over-constrain the sketch, so it was not applied", true);
      return false;
    }
    sketch = r.sketch;
    sketchDof.value = r.dof;
  }
  updateFeatures((fs) => fs.map((f) => (f.id === sketch.id ? sketch : f)), opts.coalesce ?? null);
  return true;
}

/** Live update while dragging: no undo step per mouse move. */
export function previewSketch(next: SketchFeature) {
  const d = doc.value;
  if (!d) return;
  doc.value = { ...d, features: d.features.map((f) => (f.id === next.id ? next : f)) };
  rebuild();
}

/** Records the start of a drag as one undo step. */
export function beginSketchDrag() {
  if (doc.value) history.record(doc.value);
  historyTick.value++;
}

export function endSketchDrag() {
  markDirty();
  scheduleAutosave();
}

// ---------- 3D feature tools ----------

function defaultDraft(type: SolidFeature["type"]): SolidFeature {
  const d = doc.value!;
  const unit = settings.value.defaultUnit;
  const base = { id: newId(), name: nextFeatureName(d.features, type) };
  const small = unit === "mm" || unit === "cm" || unit === "m" ? len(1, "mm") : len(0.0625, "in");
  switch (type) {
    case "extrude":
      return { ...base, type, sketchId: "", regions: [], distance: unit === "mm" ? len(10, "mm") : len(1, unit), direction: "oneSide", flip: false, operation: "add" };
    case "fillet":
      return { ...base, type, edges: [], radius: small };
    case "chamfer":
      return { ...base, type, edges: [], mode: "equal", distance: small, distance2: small, angle: deg(45), flip: false };
    case "hole":
      return {
        ...base,
        type,
        placements: [],
        holeType: "simple",
        end: "through",
        diameter: unit === "in" || unit === "ft" || unit === "yd" ? len(0.25, "in") : len(5, "mm"),
        depth: unit === "in" || unit === "ft" || unit === "yd" ? len(0.5, "in") : len(10, "mm"),
        tipAngle: deg(118),
        cboreDiameter: unit === "in" || unit === "ft" || unit === "yd" ? len(0.4375, "in") : len(10, "mm"),
        cboreDepth: unit === "in" || unit === "ft" || unit === "yd" ? len(0.25, "in") : len(5, "mm"),
        csinkDiameter: unit === "in" || unit === "ft" || unit === "yd" ? len(0.5, "in") : len(10, "mm"),
        csinkAngle: deg(82),
      };
  }
}

export function startFeatureTool(type: SolidFeature["type"]) {
  const d = doc.value;
  if (!d) return;
  if (mode.value.kind === "sketch") finishSketch();
  const draft = defaultDraft(type);
  const sel = selection.value;
  if (draft.type === "extrude") {
    const regions = sel.filter((s): s is Extract<SelItem, { kind: "region" }> => s.kind === "region");
    const sketchSel = sel.find((s) => s.kind === "feature" && d.features.find((f) => f.id === s.id)?.type === "sketch");
    if (regions.length) {
      draft.sketchId = regions[0].sketchId;
      draft.regions = regions.filter((r) => r.sketchId === draft.sketchId).map((r) => r.sample);
    } else if (sketchSel && sketchSel.kind === "feature") {
      draft.sketchId = sketchSel.id;
    } else {
      const lastSketch = [...d.features].reverse().find((f) => f.type === "sketch");
      if (lastSketch) draft.sketchId = lastSketch.id;
    }
  }
  if (draft.type === "fillet" || draft.type === "chamfer") {
    draft.edges = sel.filter((s): s is Extract<SelItem, { kind: "edge" }> => s.kind === "edge").map((s) => s.ref);
  }
  if (draft.type === "hole") {
    draft.placements = sel
      .filter((s): s is Extract<SelItem, { kind: "face" }> => s.kind === "face" && s.planar)
      .map((s) => ({ point: s.point, normal: s.normal }));
  }
  batch(() => {
    mode.value = { kind: "feature", draft, editingId: null };
    selection.value = [];
  });
  rebuild();
}

export function editFeature(id: Id) {
  const f = doc.value?.features.find((x) => x.id === id);
  if (!f) return;
  if (f.type === "sketch") return enterSketch(id);
  if (mode.value.kind === "sketch") finishSketch();
  batch(() => {
    mode.value = { kind: "feature", draft: structuredClone(f), editingId: id };
    selection.value = [];
  });
  rebuild();
}

export function updateDraft(draft: SolidFeature) {
  const m = mode.value;
  if (m.kind !== "feature") return;
  mode.value = { ...m, draft };
  rebuild();
}

export function confirmDraft() {
  const m = mode.value;
  const d = doc.value;
  if (m.kind !== "feature" || !d) return;
  const features = m.editingId ? d.features.map((f) => (f.id === m.editingId ? m.draft : f)) : [...d.features, m.draft];
  mode.value = { kind: "idle" };
  commit({ ...d, features });
  const r = resultFor(m.draft.id);
  if (r?.error) toast(`${m.draft.name}: ${r.error}`, true);
}

export function cancelDraft() {
  if (mode.value.kind !== "feature") return;
  mode.value = { kind: "idle" };
  rebuild();
}

/** Escape: back out of whatever is going on, one step at a time. */
export function escape() {
  const m = mode.value;
  if (contextMenu.value) contextMenu.value = null;
  else if (m.kind === "feature") cancelDraft();
  else if (m.kind === "placeSketch") mode.value = { kind: "idle" };
  else if (m.kind === "sketch" && m.tool !== "select") setSketchTool("select");
  else if (selection.value.length) selection.value = [];
  else if (m.kind === "sketch") finishSketch();
}

export function describeFeature(f: Feature): string {
  return FEATURE_LABELS[f.type];
}
