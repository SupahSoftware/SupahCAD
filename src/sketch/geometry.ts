// Small 2D helpers for sketch geometry.
import type { Id, SketchArc, SketchEntity, SketchFeature, SketchPoint, Vec2 } from "../core/model";

export type PointMap = Map<Id, SketchPoint>;

export function pointMap(sketch: Pick<SketchFeature, "points">): PointMap {
  return new Map(sketch.points.map((p) => [p.id, p]));
}

export function dist(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Normalizes an angle to [0, 2π). */
export function normAngle(a: number): number {
  const t = a % (2 * Math.PI);
  return t < 0 ? t + 2 * Math.PI : t;
}

export interface ArcGeom {
  cx: number;
  cy: number;
  r: number;
  /** Start angle and counter-clockwise sweep, both radians. */
  a0: number;
  sweep: number;
}

export function arcGeom(arc: SketchArc, pts: PointMap): ArcGeom | null {
  const c = pts.get(arc.center);
  const s = pts.get(arc.start);
  const e = pts.get(arc.end);
  if (!c || !s || !e) return null;
  const a0 = Math.atan2(s.y - c.y, s.x - c.x);
  const a1 = Math.atan2(e.y - c.y, e.x - c.x);
  let sweep = normAngle(a1 - a0);
  if (sweep < 1e-9) sweep = 2 * Math.PI;
  return { cx: c.x, cy: c.y, r: dist(c, s), a0, sweep };
}

export function arcMidpoint(g: ArcGeom): Vec2 {
  const a = g.a0 + g.sweep / 2;
  return [g.cx + g.r * Math.cos(a), g.cy + g.r * Math.sin(a)];
}

/** Center of the circle through three points, or null when they are in a line. */
export function circleThrough(a: Vec2, b: Vec2, c: Vec2): { x: number; y: number; r: number } | null {
  const d = 2 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a[0] ** 2 + a[1] ** 2;
  const b2 = b[0] ** 2 + b[1] ** 2;
  const c2 = c[0] ** 2 + c[1] ** 2;
  const x = (a2 * (b[1] - c[1]) + b2 * (c[1] - a[1]) + c2 * (a[1] - b[1])) / d;
  const y = (a2 * (c[0] - b[0]) + b2 * (a[0] - c[0]) + c2 * (b[0] - a[0])) / d;
  return { x, y, r: Math.hypot(a[0] - x, a[1] - y) };
}

/** Is `t` inside the ccw sweep that starts at a0? */
export function angleInSweep(t: number, a0: number, sweep: number): boolean {
  return normAngle(t - a0) <= sweep + 1e-9;
}

/** Polyline approximation of an entity, for drawing and hit testing. */
export function tessellate(e: SketchEntity, pts: PointMap, segments = 64): Vec2[] {
  if (e.kind === "line") {
    const a = pts.get(e.p1);
    const b = pts.get(e.p2);
    return a && b ? [[a.x, a.y], [b.x, b.y]] : [];
  }
  if (e.kind === "circle") {
    const c = pts.get(e.center);
    if (!c) return [];
    const out: Vec2[] = [];
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      out.push([c.x + e.radius * Math.cos(a), c.y + e.radius * Math.sin(a)]);
    }
    return out;
  }
  const g = arcGeom(e, pts);
  if (!g) return [];
  const n = Math.max(4, Math.ceil((segments * g.sweep) / (2 * Math.PI)));
  const out: Vec2[] = [];
  for (let i = 0; i <= n; i++) {
    const a = g.a0 + (g.sweep * i) / n;
    out.push([g.cx + g.r * Math.cos(a), g.cy + g.r * Math.sin(a)]);
  }
  return out;
}

export function distToSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  let t = l2 === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function distToPolyline(p: Vec2, poly: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < poly.length; i++) best = Math.min(best, distToSegment(p, poly[i], poly[i + 1]));
  return best;
}

/** Signed angle of a line from its first to second point. */
export function lineAngle(a: { x: number; y: number }, b: { x: number; y: number }): number {
  return Math.atan2(b.y - a.y, b.x - a.x);
}
