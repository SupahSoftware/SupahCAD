// Mouse handling while a sketch is open: drawing tools, selection, dragging, dimensions.
import { effect, signal, untracked } from "@preact/signals";
import type { Id, PlaneFrame, SketchFeature, Vec2 } from "../core/model";
import * as store from "../app/store";
import {
  addArc,
  addCircle,
  addConstraints,
  addLine,
  addPoint,
  addPolygon,
  addRectangle,
  deleteItems,
  dimensionFor,
  hitTest,
  pointsOf,
  snap,
  toggleConstruction,
  type EditResult,
  type SnapPoint,
} from "../sketch/edit";
import { pointMap } from "../sketch/geometry";
import type { Viewport } from "./Viewport";

/** The dimension whose value box is open, if any. */
export const editingDimension = signal<Id | null>(null);

const TOOL_HINTS: Record<store.SketchTool, string[]> = {
  select: ["Click to select, drag points or curves to move them. Ctrl+click adds to the selection."],
  line: ["Click to start a line", "Click to end the line (keeps going, Esc to stop)"],
  rectangle: ["Click the first corner", "Click the opposite corner"],
  circle: ["Click the first point", "Click to set the size"],
  arc: ["Click the first point", "Click the second point", "Click to set the bend"],
  polygon: ["Click the first point", "Click to set the size"],
  point: ["Click to place a point"],
  dimension: ["Click a line, circle or point to measure", "Click a second item, or click empty space to place the dimension"],
};

const CENTER_HINTS: Partial<Record<store.SketchTool, string[]>> = {
  rectangle: ["Click the center", "Click a corner"],
  circle: ["Click the center", "Click to set the radius"],
  arc: ["Click the center", "Click where the arc starts", "Click where it ends (counter-clockwise)"],
  polygon: ["Click the center", "Click a corner"],
};

export class SketchInteraction {
  hoverId: Id | null = null;
  preview: { sketch: SketchFeature; ids: Set<Id> } | null = null;
  snapMarker: Vec2 | null = null;
  private clicks: SnapPoint[] = [];
  private dimPick: Id[] = [];
  private press: { hit: ReturnType<typeof hitTest>; local: Vec2; started: boolean; start: Map<Id, Vec2> } | null = null;

  readonly dispose: () => void;

  constructor(private readonly vp: Viewport) {
    let lastTool = "";
    this.dispose = effect(() => {
      const m = store.mode.value;
      const key = m.kind === "sketch" ? `${m.sketchId}:${m.tool}:${m.shapeMode}` : "";
      untracked(() => {
        if (key !== lastTool) {
          lastTool = key;
          this.reset();
        }
        this.updateHint();
      });
    });
  }

  private get mode() {
    const m = store.mode.value;
    return m.kind === "sketch" ? m : null;
  }

  private get sketch(): SketchFeature | null {
    return store.activeSketch.value;
  }

  private frame(): PlaneFrame | null {
    const s = this.sketch;
    return s ? this.vp.frameOfSketch(s) : null;
  }

  private local(px: number, py: number): Vec2 | null {
    const f = this.frame();
    return f ? (this.vp.planePoint(f, px, py)?.local ?? null) : null;
  }

  private tolerance() {
    return 8 * this.vp.mmPerPixel;
  }

  reset() {
    this.clicks = [];
    this.dimPick = [];
    this.preview = null;
    this.snapMarker = null;
    this.press = null;
    this.updateHint();
    this.vp.refreshOverlays();
    this.vp.updateCursor();
  }

  /** Esc: drop a half-drawn shape. Returns true if there was one. */
  cancel(): boolean {
    if (this.clicks.length || this.dimPick.length || editingDimension.value) {
      editingDimension.value = null;
      this.reset();
      return true;
    }
    return false;
  }

  private updateHint() {
    const m = this.mode;
    if (!m) return;
    const hints = (m.shapeMode === "center" && CENTER_HINTS[m.tool]) || TOOL_HINTS[m.tool];
    const step = m.tool === "dimension" ? this.dimPick.length : this.clicks.length;
    store.hint.value = hints[Math.min(step, hints.length - 1)];
  }

  leave() {
    if (this.hoverId || this.snapMarker || this.preview) {
      this.hoverId = null;
      this.snapMarker = null;
      if (!this.clicks.length) this.preview = null;
      this.vp.refreshOverlays();
    }
  }

  // ---------- Pointer events ----------

  down(px: number, py: number, _e: PointerEvent) {
    const m = this.mode;
    const s = this.sketch;
    const p = this.local(px, py);
    if (!m || !s || !p || m.tool !== "select") return;
    const hit = hitTest(s, p, this.tolerance());
    if (!hit) return;
    const ids = hit.kind === "point" ? [hit.id] : pointsOf(s, hit.id);
    const pts = pointMap(s);
    const start = new Map(ids.filter((id) => id !== "origin").map((id) => [id, [pts.get(id)!.x, pts.get(id)!.y] as Vec2]));
    this.press = { hit, local: p, started: false, start };
  }

  move(px: number, py: number, e: PointerEvent) {
    const m = this.mode;
    const s = this.sketch;
    const p = this.local(px, py);
    if (!m || !s || !p) return;

    // Dragging geometry with the solver following along.
    if (this.press && e.buttons & 1) {
      const dx = p[0] - this.press.local[0];
      const dy = p[1] - this.press.local[1];
      if (!this.press.started && Math.hypot(dx, dy) < 3 * this.vp.mmPerPixel) return;
      if (!this.press.started) {
        this.press.started = true;
        store.beginSketchDrag();
      }
      const drags = [...this.press.start].map(([point, [x, y]]) => ({ point, x: x + dx, y: y + dy }));
      if (!drags.length) return;
      const r = store.getSolver().solve(s, drags);
      if (r.ok) {
        store.previewSketch(r.sketch);
        store.sketchDof.value = r.dof;
      }
      return;
    }

    const tol = this.tolerance();
    let changed = false;
    if (m.tool === "select" || m.tool === "dimension") {
      const hit = hitTest(s, p, tol);
      const id = hit?.id ?? null;
      if (id !== this.hoverId) {
        this.hoverId = id;
        changed = true;
      }
    } else {
      const sp = snap(s, p, tol);
      const marker = sp.target ? sp.p : null;
      if (JSON.stringify(marker) !== JSON.stringify(this.snapMarker)) changed = true;
      this.snapMarker = marker;
      const hov = sp.target?.id ?? null;
      if (hov !== this.hoverId) {
        this.hoverId = hov;
        changed = true;
      }
      if (this.clicks.length) {
        const r = this.attempt([...this.clicks, sp], true);
        this.preview = r ? { sketch: r.sketch, ids: newIds(s, r.sketch) } : null;
        changed = true;
      }
    }
    if (changed) this.vp.refreshOverlays();
  }

  up(px: number, py: number, e: PointerEvent, moved: boolean) {
    const m = this.mode;
    const s = this.sketch;
    const p = this.local(px, py);
    const press = this.press;
    this.press = null;
    if (press?.started) {
      store.endSketchDrag();
      return;
    }
    if (!m || !s || !p || moved) return;
    const additive = e.ctrlKey || e.shiftKey || e.metaKey;
    const tol = this.tolerance();

    if (m.tool === "select") {
      const hit = hitTest(s, p, tol);
      if (!hit) {
        if (!additive) store.selection.value = [];
        return;
      }
      const item: store.SelItem = { kind: "sk", id: hit.id };
      const has = store.selection.value.some((x) => x.kind === "sk" && x.id === hit.id);
      store.selection.value = additive
        ? has
          ? store.selection.value.filter((x) => !(x.kind === "sk" && x.id === hit.id))
          : [...store.selection.value, item]
        : [item];
      return;
    }

    if (m.tool === "dimension") return this.dimensionClick(s, p, tol);

    const sp = snap(s, p, tol);
    const clicks = [...this.clicks, sp];
    const needed = m.tool === "arc" ? 3 : m.tool === "point" ? 1 : 2;
    if (clicks.length < needed) {
      this.clicks = clicks;
      this.updateHint();
      return;
    }
    const r = this.attempt(clicks, false);
    this.preview = null;
    if (!r || r.created.length === 0) {
      this.clicks = [];
      this.updateHint();
      return;
    }
    const ok = store.applySketchEdit(r.sketch);
    // Lines keep going from where the last one ended, unless it closed onto existing geometry.
    if (ok && m.tool === "line" && r.endPoint && sp.target?.kind !== "point") {
      const solved = store.activeSketch.value!;
      const end = solved.points.find((q) => q.id === r.endPoint)!;
      this.clicks = [{ p: [end.x, end.y], target: { kind: "point", id: end.id } }];
    } else {
      this.clicks = [];
    }
    this.updateHint();
  }

  double(px: number, py: number) {
    const s = this.sketch;
    const p = this.local(px, py);
    if (!s || !p || this.mode?.tool !== "select") return;
    // Double-click a curve to select everything connected to it.
    const hit = hitTest(s, p, this.tolerance());
    if (hit?.kind !== "entity") return;
    const seen = new Set<Id>([hit.id]);
    let grew = true;
    while (grew) {
      grew = false;
      const pts = new Set([...seen].flatMap((id) => pointsOf(s, id)));
      for (const e of s.entities) {
        if (!seen.has(e.id) && pointsOf(s, e.id).some((q) => pts.has(q) && q !== "origin")) {
          seen.add(e.id);
          grew = true;
        }
      }
    }
    store.selection.value = [...seen].map((id) => ({ kind: "sk", id }));
  }

  /** The edit the current tool would make with these clicks. */
  private attempt(clicks: SnapPoint[], previewing: boolean): EditResult | null {
    const m = this.mode;
    const s = this.sketch;
    if (!m || !s) return null;
    const c = m.construction;
    switch (m.tool) {
      case "line":
        return clicks.length >= 2 ? addLine(s, clicks[0], clicks[1], c) : null;
      case "rectangle":
        return clicks.length >= 2 ? addRectangle(s, clicks[0], clicks[1], m.shapeMode, c) : null;
      case "circle":
        return clicks.length >= 2 ? addCircle(s, clicks[0], clicks[1], m.shapeMode, c) : null;
      case "polygon":
        return clicks.length >= 2 ? addPolygon(s, clicks[0], clicks[1], m.polygonSides, m.shapeMode, c) : null;
      case "point":
        return clicks.length >= 1 ? addPoint(s, clicks[0]) : null;
      case "arc":
        if (clicks.length === 2 && previewing) {
          // Show a straight guide until the third click picks the bend or end.
          return m.shapeMode === "center" ? addLine(s, clicks[0], clicks[1], true) : addLine(s, clicks[0], clicks[1], true);
        }
        return clicks.length >= 3 ? addArc(s, [clicks[0], clicks[1], clicks[2]], m.shapeMode, c) : null;
      default:
        return null;
    }
  }

  private dimensionClick(s: SketchFeature, p: Vec2, tol: number) {
    const hit = hitTest(s, p, tol);
    if (hit && this.dimPick.length === 0) {
      this.dimPick = [hit.id];
      store.selection.value = [{ kind: "sk", id: hit.id }];
      this.updateHint();
      return;
    }
    const ids = hit && !this.dimPick.includes(hit.id) ? [...this.dimPick, hit.id] : this.dimPick;
    if (!ids.length) return;
    // Two picks place the label at the second click; one pick plus empty space places it there.
    const dim = dimensionFor(s, ids, p, store.settings.value.defaultUnit) ?? (ids.length > 1 ? dimensionFor(s, [ids[0]], p, store.settings.value.defaultUnit) : null);
    this.dimPick = [];
    store.selection.value = [];
    this.updateHint();
    if (!dim) {
      store.toast("Those can't be dimensioned together", true);
      return;
    }
    const next = addConstraints(s, [dim]);
    const id = next.constraints[next.constraints.length - 1].id;
    if (store.applySketchEdit(next)) editingDimension.value = id;
  }

  // ---------- Commands ----------

  contextItems(px: number, py: number): store.MenuEntry[] {
    const s = this.sketch;
    const p = this.local(px, py);
    if (!s || !p) return [];
    const hit = hitTest(s, p, this.tolerance());
    if (!hit) return [];
    const sel = store.selection.value.some((x) => x.kind === "sk" && x.id === hit.id) ? selectedIds() : [hit.id];
    const items: store.MenuEntry[] = [];
    if (hit.kind === "entity") items.push({ label: "Toggle construction", icon: "construction", run: () => toggleConstructionOf(sel) });
    if (hit.id !== "origin") items.push({ label: "Delete", icon: "trash", danger: true, run: () => deleteSketchItems(sel) });
    return items;
  }
}

function newIds(before: SketchFeature, after: SketchFeature): Set<Id> {
  const had = new Set(before.entities.map((e) => e.id));
  return new Set(after.entities.filter((e) => !had.has(e.id)).map((e) => e.id));
}

export function selectedIds(): Id[] {
  return store.selection.value.filter((x): x is Extract<store.SelItem, { kind: "sk" }> => x.kind === "sk").map((x) => x.id);
}

export function deleteSketchItems(ids: Id[] = selectedIds()) {
  const s = store.activeSketch.value;
  if (!s || !ids.length) return;
  store.applySketchEdit(deleteItems(s, ids));
  store.selection.value = [];
}

export function toggleConstructionOf(ids: Id[] = selectedIds()) {
  const s = store.activeSketch.value;
  const m = store.mode.value;
  if (!s || m.kind !== "sketch") return;
  const entities = ids.filter((id) => s.entities.some((e) => e.id === id));
  if (entities.length) {
    store.applySketchEdit(toggleConstruction(s, entities), { solve: false });
  } else {
    store.setSketchOptions({ construction: !m.construction });
    store.toast(m.construction ? "Drawing normal geometry" : "Drawing construction geometry");
  }
}
