// Pure sketch edits: drawing shapes, snapping, constraints, dimensions and deletion.
// Every function returns a new sketch; nothing is mutated.
import {
  newId,
  ORIGIN_POINT,
  type DimensionConstraint,
  type Id,
  type NewConstraint,
  type SketchConstraint,
  type SketchEntity,
  type SketchFeature,
  type Vec2,
} from "../core/model";
import { fromMm, type LengthUnit } from "../core/units";
import { angleInSweep, circleThrough, dist, distToPolyline, lineAngle, pointMap, tessellate } from "./geometry";

/** A clicked location, possibly snapped to an existing point or curve. */
export interface SnapPoint {
  p: Vec2;
  target?: { kind: "point"; id: Id } | { kind: "entity"; id: Id };
}

export type ShapeMode = "corner" | "center";

const clone = (s: SketchFeature): SketchFeature => ({
  ...s,
  points: [...s.points],
  entities: [...s.entities],
  constraints: [...s.constraints],
});

function addConstraint(s: SketchFeature, c: NewConstraint): Id {
  const id = newId();
  s.constraints.push({ ...c, id } as SketchConstraint);
  return id;
}

/** Uses the snapped point if there is one, else adds a new point (on the snapped curve if any). */
function resolvePoint(s: SketchFeature, sp: SnapPoint): Id {
  if (sp.target?.kind === "point") return sp.target.id;
  const id = newId();
  s.points.push({ id, x: sp.p[0], y: sp.p[1] });
  if (sp.target?.kind === "entity") constrainOnto(s, id, sp.target.id);
  return id;
}

function constrainOnto(s: SketchFeature, point: Id, entity: Id) {
  const e = s.entities.find((x) => x.id === entity);
  if (!e) return;
  if (e.kind === "line") addConstraint(s, { kind: "pointOnLine", point, line: entity });
  else addConstraint(s, { kind: "pointOnCurve", point, curve: entity });
}

function newPoint(s: SketchFeature, p: Vec2): Id {
  const id = newId();
  s.points.push({ id, x: p[0], y: p[1] });
  return id;
}

function addLineEntity(s: SketchFeature, p1: Id, p2: Id, construction: boolean): Id {
  const id = newId();
  s.entities.push({ id, kind: "line", p1, p2, ...(construction ? { construction } : {}) });
  return id;
}

/** Lines within this angle of horizontal or vertical get a constraint automatically. */
export const INFER_ANGLE = (2.5 * Math.PI) / 180;

export function inferAxis(a: Vec2, b: Vec2): "horizontal" | "vertical" | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  if (Math.hypot(dx, dy) < 1e-9) return null;
  const ang = Math.abs(Math.atan2(dy, dx));
  if (ang < INFER_ANGLE || Math.abs(ang - Math.PI) < INFER_ANGLE) return "horizontal";
  if (Math.abs(ang - Math.PI / 2) < INFER_ANGLE) return "vertical";
  return null;
}

export interface EditResult {
  sketch: SketchFeature;
  /** Ids of the new entities (for selection or chaining). */
  created: Id[];
  /** For lines: the end point, so the next line can start there. */
  endPoint?: Id;
}

export function addLine(sketch: SketchFeature, a: SnapPoint, b: SnapPoint, construction = false): EditResult {
  const s = clone(sketch);
  const p1 = resolvePoint(s, a);
  const p2 = resolvePoint(s, b);
  if (p1 === p2) return { sketch, created: [] };
  const id = addLineEntity(s, p1, p2, construction);
  const axis = inferAxis(a.p, b.p);
  if (axis) addConstraint(s, { kind: axis, line: id });
  return { sketch: s, created: [id], endPoint: p2 };
}

export function addPoint(sketch: SketchFeature, a: SnapPoint): EditResult {
  if (a.target?.kind === "point") return { sketch, created: [] };
  const s = clone(sketch);
  const id = resolvePoint(s, a);
  return { sketch: s, created: [id] };
}

export function addRectangle(sketch: SketchFeature, a: SnapPoint, b: SnapPoint, mode: ShapeMode, construction = false): EditResult {
  const s = clone(sketch);
  let c0: Vec2, c2: Vec2;
  if (mode === "corner") {
    c0 = a.p;
    c2 = b.p;
  } else {
    const dx = b.p[0] - a.p[0];
    const dy = b.p[1] - a.p[1];
    c0 = [a.p[0] - dx, a.p[1] - dy];
    c2 = b.p;
  }
  if (Math.abs(c2[0] - c0[0]) < 1e-9 || Math.abs(c2[1] - c0[1]) < 1e-9) return { sketch, created: [] };
  const corners: Vec2[] = [c0, [c2[0], c0[1]], c2, [c0[0], c2[1]]];
  const ids = corners.map((c, i) => {
    if (mode === "corner" && i === 0) return resolvePoint(s, a);
    if (i === 2) return resolvePoint(s, b);
    return newPoint(s, c);
  });
  const lines = ids.map((p, i) => addLineEntity(s, p, ids[(i + 1) % 4], construction));
  addConstraint(s, { kind: "horizontal", line: lines[0] });
  addConstraint(s, { kind: "horizontal", line: lines[2] });
  addConstraint(s, { kind: "vertical", line: lines[1] });
  addConstraint(s, { kind: "vertical", line: lines[3] });
  if (mode === "center") {
    const center = resolvePoint(s, a);
    const diag = addLineEntity(s, ids[0], ids[2], true);
    addConstraint(s, { kind: "midpoint", point: center, line: diag });
  }
  return { sketch: s, created: lines };
}

export function addCircle(sketch: SketchFeature, a: SnapPoint, b: SnapPoint, mode: ShapeMode, construction = false): EditResult {
  const s = clone(sketch);
  if (mode === "center") {
    const r = dist({ x: a.p[0], y: a.p[1] }, { x: b.p[0], y: b.p[1] });
    if (r < 1e-9) return { sketch, created: [] };
    const center = resolvePoint(s, a);
    const id = newId();
    s.entities.push({ id, kind: "circle", center, radius: r, ...(construction ? { construction } : {}) });
    if (b.target?.kind === "point") addConstraint(s, { kind: "pointOnCurve", point: b.target.id, curve: id });
    return { sketch: s, created: [id] };
  }
  // Corner to corner: a and b are the ends of a diameter.
  const r = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) / 2;
  if (r < 1e-9) return { sketch, created: [] };
  const center = newPoint(s, [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2]);
  const id = newId();
  s.entities.push({ id, kind: "circle", center, radius: r, ...(construction ? { construction } : {}) });
  for (const sp of [a, b]) if (sp.target) addConstraint(s, { kind: "pointOnCurve", point: resolvePoint(s, sp), curve: id });
  return { sketch: s, created: [id] };
}

/**
 * Center mode: points are [center, start, end]; the arc runs counter-clockwise from start
 * to the end's direction. Corner mode (three point): [start, end, a point on the arc].
 */
export function addArc(sketch: SketchFeature, pts: [SnapPoint, SnapPoint, SnapPoint], mode: ShapeMode, construction = false): EditResult {
  const s = clone(sketch);
  let center: Vec2, start: SnapPoint, end: SnapPoint;
  if (mode === "center") {
    center = pts[0].p;
    start = pts[1];
    const r = Math.hypot(start.p[0] - center[0], start.p[1] - center[1]);
    const ang = Math.atan2(pts[2].p[1] - center[1], pts[2].p[0] - center[0]);
    end = pts[2].target?.kind === "point" ? pts[2] : { p: [center[0] + r * Math.cos(ang), center[1] + r * Math.sin(ang)], target: pts[2].target };
    if (r < 1e-9) return { sketch, created: [] };
  } else {
    const c = circleThrough(pts[0].p, pts[2].p, pts[1].p);
    if (!c) return { sketch, created: [] };
    center = [c.x, c.y];
    const a0 = Math.atan2(pts[0].p[1] - c.y, pts[0].p[0] - c.x);
    const a1 = Math.atan2(pts[1].p[1] - c.y, pts[1].p[0] - c.x);
    const am = Math.atan2(pts[2].p[1] - c.y, pts[2].p[0] - c.x);
    const sweep = (((a1 - a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    // Arcs are stored counter-clockwise; flip the ends if the middle point says clockwise.
    [start, end] = angleInSweep(am, a0, sweep) ? [pts[0], pts[1]] : [pts[1], pts[0]];
  }
  const centerId = mode === "center" ? resolvePoint(s, pts[0]) : newPoint(s, center);
  const startId = resolvePoint(s, start);
  const endId = resolvePoint(s, end);
  if (startId === endId) return { sketch, created: [] };
  const id = newId();
  s.entities.push({ id, kind: "arc", center: centerId, start: startId, end: endId, ...(construction ? { construction } : {}) });
  return { sketch: s, created: [id] };
}

/**
 * Regular polygon. Center mode: a is the center, b a corner. Corner mode: a and b are
 * opposite corners of the box the polygon fits in.
 */
export function addPolygon(sketch: SketchFeature, a: SnapPoint, b: SnapPoint, sides: number, mode: ShapeMode, construction = false): EditResult {
  const n = Math.max(3, Math.min(64, Math.round(sides)));
  const s = clone(sketch);
  let c: Vec2, r: number, phase: number;
  if (mode === "center") {
    c = a.p;
    r = Math.hypot(b.p[0] - c[0], b.p[1] - c[1]);
    phase = Math.atan2(b.p[1] - c[1], b.p[0] - c[0]);
  } else {
    c = [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2];
    r = Math.min(Math.abs(b.p[0] - a.p[0]), Math.abs(b.p[1] - a.p[1])) / 2;
    phase = Math.PI / 2;
  }
  if (r < 1e-9) return { sketch, created: [] };
  const centerId = mode === "center" ? resolvePoint(s, a) : newPoint(s, c);
  const circle = newId();
  s.entities.push({ id: circle, kind: "circle", center: centerId, radius: r, construction: true });
  const ids: Id[] = [];
  for (let i = 0; i < n; i++) {
    const ang = phase + (2 * Math.PI * i) / n;
    const p: Vec2 = [c[0] + r * Math.cos(ang), c[1] + r * Math.sin(ang)];
    ids.push(mode === "center" && i === 0 && b.target?.kind === "point" ? b.target.id : newPoint(s, p));
  }
  const lines = ids.map((p, i) => addLineEntity(s, p, ids[(i + 1) % n], construction));
  for (const p of ids) addConstraint(s, { kind: "pointOnCurve", point: p, curve: circle });
  for (let i = 1; i < n; i++) addConstraint(s, { kind: "equal", a: lines[0], b: lines[i] });
  return { sketch: s, created: lines };
}

// ---------- Snapping and hit testing ----------

export interface Hit {
  kind: "point" | "entity";
  id: Id;
  distance: number;
}

/**
 * What is under the cursor. Points win over curves when both are close. Distances are in
 * sketch mm; `tolerance` should be a few screen pixels converted to mm.
 */
export function hitTest(sketch: SketchFeature, p: Vec2, tolerance: number, exclude: Set<Id> = new Set()): Hit | null {
  let best: Hit | null = null;
  for (const pt of sketch.points) {
    if (exclude.has(pt.id)) continue;
    const d = Math.hypot(pt.x - p[0], pt.y - p[1]);
    if (d <= tolerance && (!best || d < best.distance)) best = { kind: "point", id: pt.id, distance: d };
  }
  if (best) return best;
  const pts = pointMap(sketch);
  for (const e of sketch.entities) {
    if (exclude.has(e.id)) continue;
    const d = distToPolyline(p, tessellate(e, pts));
    if (d <= tolerance && (!best || d < best.distance)) best = { kind: "entity", id: e.id, distance: d };
  }
  return best;
}

/** Snaps the cursor to a nearby point (exactly) or curve (projected onto it). */
export function snap(sketch: SketchFeature, p: Vec2, tolerance: number, exclude: Set<Id> = new Set()): SnapPoint {
  const hit = hitTest(sketch, p, tolerance, exclude);
  if (!hit) return { p };
  const pts = pointMap(sketch);
  if (hit.kind === "point") {
    const q = pts.get(hit.id)!;
    return { p: [q.x, q.y], target: { kind: "point", id: hit.id } };
  }
  const e = sketch.entities.find((x) => x.id === hit.id)!;
  return { p: projectOnto(e, pts, p), target: { kind: "entity", id: e.id } };
}

function projectOnto(e: SketchEntity, pts: ReturnType<typeof pointMap>, p: Vec2): Vec2 {
  if (e.kind === "line") {
    const a = pts.get(e.p1)!;
    const b = pts.get(e.p2)!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a.x) * dx + (p[1] - a.y) * dy) / l2));
    return [a.x + t * dx, a.y + t * dy];
  }
  const c = pts.get(e.center)!;
  const r = e.kind === "circle" ? e.radius : dist(c, pts.get(e.start)!);
  const ang = Math.atan2(p[1] - c.y, p[0] - c.x);
  return [c.x + r * Math.cos(ang), c.y + r * Math.sin(ang)];
}

// ---------- Constraints from a selection ----------

export type ConstraintTool =
  | "coincident"
  | "horizontal"
  | "vertical"
  | "parallel"
  | "perpendicular"
  | "equal"
  | "tangent"
  | "midpoint"
  | "fix";

export const CONSTRAINT_LABELS: Record<ConstraintTool, string> = {
  coincident: "Coincident",
  horizontal: "Horizontal",
  vertical: "Vertical",
  parallel: "Parallel",
  perpendicular: "Perpendicular",
  equal: "Equal",
  tangent: "Tangent",
  midpoint: "Midpoint",
  fix: "Fix",
};

interface Sorted {
  points: Id[];
  lines: Id[];
  curves: Id[];
}

function sortSelection(sketch: SketchFeature, ids: Id[]): Sorted {
  const out: Sorted = { points: [], lines: [], curves: [] };
  for (const id of ids) {
    if (sketch.points.some((p) => p.id === id)) out.points.push(id);
    const e = sketch.entities.find((x) => x.id === id);
    if (e?.kind === "line") out.lines.push(id);
    else if (e) out.curves.push(id);
  }
  return out;
}

/** The constraints a toolbar button adds for the current selection, or a hint when it does not fit. */
export function constraintsFor(tool: ConstraintTool, sketch: SketchFeature, ids: Id[]): NewConstraint[] | string {
  const { points, lines, curves } = sortSelection(sketch, ids);
  const total = points.length + lines.length + curves.length;
  switch (tool) {
    case "coincident":
      if (points.length === 2 && total === 2) return [{ kind: "coincident", a: points[0], b: points[1] }];
      if (points.length === 1 && lines.length === 1 && total === 2) return [{ kind: "pointOnLine", point: points[0], line: lines[0] }];
      if (points.length === 1 && curves.length === 1 && total === 2) return [{ kind: "pointOnCurve", point: points[0], curve: curves[0] }];
      return "Select two points, or a point and a curve";
    case "horizontal":
    case "vertical":
      if (lines.length > 0 && total === lines.length) return lines.map((line) => ({ kind: tool, line }));
      if (points.length === 2 && total === 2)
        return [{ kind: tool === "horizontal" ? "horizontalPoints" : "verticalPoints", a: points[0], b: points[1] }];
      return "Select lines, or two points";
    case "parallel":
      if (lines.length >= 2 && total === lines.length) return lines.slice(1).map((b) => ({ kind: "parallel", a: lines[0], b }));
      return "Select two or more lines";
    case "perpendicular":
      if (lines.length === 2 && total === 2) return [{ kind: "perpendicular", a: lines[0], b: lines[1] }];
      return "Select two lines";
    case "equal":
      if (lines.length >= 2 && total === lines.length) return lines.slice(1).map((b) => ({ kind: "equal", a: lines[0], b }));
      if (curves.length >= 2 && total === curves.length) return curves.slice(1).map((b) => ({ kind: "equal", a: curves[0], b }));
      return "Select two or more lines, or two or more circles and arcs";
    case "tangent":
      if (total === 2 && curves.length >= 1 && points.length === 0) {
        const [a, b] = [...lines, ...curves];
        return [{ kind: "tangent", a, b }];
      }
      return "Select a curve and a line, or two curves";
    case "midpoint":
      if (points.length === 1 && lines.length === 1 && total === 2) return [{ kind: "midpoint", point: points[0], line: lines[0] }];
      return "Select a point and a line";
    case "fix": {
      const pts = new Set(points);
      for (const id of lines) {
        const l = sketch.entities.find((e) => e.id === id);
        if (l?.kind === "line") {
          pts.add(l.p1);
          pts.add(l.p2);
        }
      }
      for (const id of curves) {
        const c = sketch.entities.find((e) => e.id === id);
        if (c && c.kind !== "line") pts.add(c.center);
      }
      const fixed = new Set(sketch.constraints.filter((c) => c.kind === "fix").map((c) => (c as { point: Id }).point));
      const add = [...pts].filter((p) => !fixed.has(p));
      if (add.length === 0) return total ? "Already fixed" : "Select points or curves to fix in place";
      return add.map((point) => ({ kind: "fix", point }));
    }
  }
}

export function addConstraints(sketch: SketchFeature, cs: NewConstraint[]): SketchFeature {
  const s = clone(sketch);
  for (const c of cs) addConstraint(s, c);
  return s;
}

// ---------- Dimensions ----------

/** A dimension for the picked items with their current measured value, or null if they do not take one. */
export function dimensionFor(sketch: SketchFeature, ids: Id[], label: Vec2, unit: LengthUnit): NewConstraint | null {
  const { points, lines, curves } = sortSelection(sketch, ids);
  const pts = pointMap(sketch);
  const L = (mm: number) => ({ value: fromMm(mm, unit), unit });
  const line = (id: Id) => sketch.entities.find((e) => e.id === id) as Extract<SketchEntity, { kind: "line" }>;
  if (ids.length === 1 && lines.length === 1) {
    const l = line(lines[0]);
    return { kind: "length", line: l.id, value: L(dist(pts.get(l.p1)!, pts.get(l.p2)!)), label };
  }
  if (ids.length === 1 && curves.length === 1) {
    const e = sketch.entities.find((x) => x.id === curves[0])!;
    if (e.kind === "circle") return { kind: "diameter", curve: e.id, value: L(e.radius * 2), label };
    if (e.kind === "arc") return { kind: "radius", curve: e.id, value: L(dist(pts.get(e.center)!, pts.get(e.start)!)), label };
  }
  if (points.length === 2 && ids.length === 2) {
    return { kind: "distance", a: points[0], b: points[1], value: L(dist(pts.get(points[0])!, pts.get(points[1])!)), label };
  }
  if (points.length === 1 && lines.length === 1 && ids.length === 2) {
    const l = line(lines[0]);
    const p = pts.get(points[0])!;
    const a = pts.get(l.p1)!;
    const b = pts.get(l.p2)!;
    const d = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / (dist(a, b) || 1);
    return { kind: "distance", a: points[0], b: lines[0], value: L(d), label };
  }
  if (lines.length === 2 && ids.length === 2) {
    const [la, lb] = [line(lines[0]), line(lines[1])];
    const angA = lineAngle(pts.get(la.p1)!, pts.get(la.p2)!);
    const angB = lineAngle(pts.get(lb.p1)!, pts.get(lb.p2)!);
    let between = Math.abs(((angB - angA) * 180) / Math.PI) % 180;
    if (between > 90) between = 180 - between;
    if (between < 0.01) {
      // Parallel lines: distance from one line's start point to the other line.
      const p = pts.get(lb.p1)!;
      const a = pts.get(la.p1)!;
      const b = pts.get(la.p2)!;
      const d = Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) / (dist(a, b) || 1);
      return { kind: "distance", a: lb.p1, b: la.id, value: L(d), label };
    }
    return { kind: "angle", a: la.id, b: lb.id, value: { value: between, unit: "deg" }, label };
  }
  return null;
}

export function updateDimension(sketch: SketchFeature, id: Id, value: DimensionConstraint["value"]): SketchFeature {
  return {
    ...sketch,
    constraints: sketch.constraints.map((c) => (c.id === id && "value" in c ? ({ ...c, value } as SketchConstraint) : c)),
  };
}

export function moveDimensionLabel(sketch: SketchFeature, id: Id, label: Vec2): SketchFeature {
  return {
    ...sketch,
    constraints: sketch.constraints.map((c) => (c.id === id && "value" in c ? { ...c, label } : c)),
  };
}

// ---------- Deleting and construction ----------

/** Every point or entity id a constraint refers to. */
export function constraintRefs(c: SketchConstraint): Id[] {
  switch (c.kind) {
    case "coincident":
    case "horizontalPoints":
    case "verticalPoints":
    case "parallel":
    case "perpendicular":
    case "equal":
    case "tangent":
    case "distance":
    case "angle":
      return [c.a, c.b];
    case "pointOnLine":
    case "midpoint":
      return [c.point, c.line];
    case "pointOnCurve":
      return [c.point, c.curve];
    case "horizontal":
    case "vertical":
    case "length":
      return [c.line];
    case "radius":
    case "diameter":
      return [c.curve];
    case "fix":
      return [c.point];
  }
}

function entityPoints(e: SketchEntity): Id[] {
  if (e.kind === "line") return [e.p1, e.p2];
  if (e.kind === "circle") return [e.center];
  return [e.center, e.start, e.end];
}

/**
 * Deletes points, curves and constraints. Curves that lose a point go too, constraints that
 * lose anything go, and points left orphaned by deleted curves are cleaned up. Construction
 * helpers that only existed for deleted shapes (a polygon's circle, a rectangle's diagonal)
 * are removed as well. The origin cannot be deleted.
 */
export function deleteItems(sketch: SketchFeature, ids: Id[]): SketchFeature {
  const del = new Set(ids.filter((id) => id !== ORIGIN_POINT));
  const deadPoints = new Set(sketch.points.filter((p) => del.has(p.id)).map((p) => p.id));
  const deadEntities = new Set<Id>();
  let constraints = sketch.constraints.filter((c) => !del.has(c.id));
  // Only cascade from geometry deletes: removing a dimension must not remove its points.
  const referencedBefore = new Set(constraints.flatMap(constraintRefs));
  for (let changed = true; changed; ) {
    changed = false;
    for (const e of sketch.entities) {
      if (deadEntities.has(e.id)) continue;
      if (del.has(e.id) || entityPoints(e).some((p) => deadPoints.has(p))) {
        deadEntities.add(e.id);
        changed = true;
      }
    }
    const alive = sketch.entities.filter((e) => !deadEntities.has(e.id));
    const removed = sketch.entities.filter((e) => deadEntities.has(e.id));
    const usedByAlive = new Set(alive.flatMap(entityPoints));
    const usedByRemoved = new Set(removed.flatMap(entityPoints));
    for (const p of usedByRemoved) {
      if (!usedByAlive.has(p) && p !== ORIGIN_POINT && !deadPoints.has(p)) {
        deadPoints.add(p);
        changed = true;
      }
    }
    constraints = constraints.filter((c) => !constraintRefs(c).some((r) => deadPoints.has(r) || deadEntities.has(r)));
    const referencedNow = new Set(constraints.flatMap(constraintRefs));
    for (const e of alive) {
      if (!e.construction) continue;
      const orphanedHelper = referencedBefore.has(e.id) && !referencedNow.has(e.id);
      const sharedOnlyWithRemoved = entityPoints(e).every((p) => usedByRemoved.has(p));
      if (orphanedHelper || sharedOnlyWithRemoved) {
        deadEntities.add(e.id);
        changed = true;
      }
    }
    // Helper points (like a rectangle's center) that only their constraints held on to.
    for (const p of sketch.points) {
      if (deadPoints.has(p.id) || p.id === ORIGIN_POINT) continue;
      if (referencedBefore.has(p.id) && !referencedNow.has(p.id) && !usedByAlive.has(p.id)) {
        deadPoints.add(p.id);
        changed = true;
      }
    }
  }
  return {
    ...sketch,
    points: sketch.points.filter((p) => !deadPoints.has(p.id)),
    entities: sketch.entities.filter((e) => !deadEntities.has(e.id)),
    constraints,
  };
}

export function toggleConstruction(sketch: SketchFeature, ids: Id[]): SketchFeature {
  const set = new Set(ids);
  const targets = sketch.entities.filter((e) => set.has(e.id));
  const makeConstruction = targets.some((e) => !e.construction);
  return {
    ...sketch,
    entities: sketch.entities.map((e) => {
      if (!set.has(e.id)) return e;
      const { construction: _, ...rest } = e;
      return makeConstruction ? { ...rest, construction: true } : (rest as SketchEntity);
    }),
  };
}

/** Moves every point by an offset (used when dragging a whole curve). */
export function pointsOf(sketch: SketchFeature, entityId: Id): Id[] {
  const e = sketch.entities.find((x) => x.id === entityId);
  return e ? entityPoints(e) : [];
}
