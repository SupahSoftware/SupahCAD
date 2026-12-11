// Finds the closed regions of a sketch, the things you can extrude.
//
// Curves that meet at shared endpoints form a planar graph. Walking its faces gives the
// smallest closed loops; loops inside other loops become holes. Curves that cross without
// sharing an endpoint are not split (v1 keeps this simple). Construction geometry is ignored.
import type { Id, SketchFeature, Vec2 } from "../core/model";
import { arcGeom, arcMidpoint, pointMap, tessellate } from "./geometry";

export type Segment =
  | { kind: "line"; a: Vec2; b: Vec2 }
  /** Arc from a to b passing through mid. */
  | { kind: "arc"; a: Vec2; mid: Vec2; b: Vec2 }
  | { kind: "circle"; center: Vec2; r: number };

export interface Loop {
  segments: Segment[];
  /** Polygon approximation (closed, first point not repeated). */
  poly: Vec2[];
  area: number;
}

export interface Region {
  outer: Loop;
  holes: Loop[];
  /** A point inside the region (not in a hole), used to pick it. */
  sample: Vec2;
  area: number;
}

const TOL = 1e-6;

export function polygonArea(poly: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i];
    const [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}

export function pointInPolygon(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function regionContains(r: Pick<Region, "outer" | "holes">, p: Vec2): boolean {
  return pointInPolygon(p, r.outer.poly) && !r.holes.some((h) => pointInPolygon(p, h.poly));
}

interface HalfEdge {
  from: number;
  to: number;
  /** Departure angle at `from`. */
  angle: number;
  seg: Segment;
  poly: Vec2[];
  used: boolean;
  twin?: HalfEdge;
}

function reverseSeg(s: Segment): Segment {
  if (s.kind === "line") return { kind: "line", a: s.b, b: s.a };
  if (s.kind === "arc") return { kind: "arc", a: s.b, mid: s.mid, b: s.a };
  return s;
}

function dropLast(poly: Vec2[]): Vec2[] {
  return poly.slice(0, -1);
}

export function findRegions(sketch: SketchFeature): Region[] {
  const pts = pointMap(sketch);
  const loops: Loop[] = [];

  // Merge points that sit on top of each other into graph vertices.
  const verts: Vec2[] = [];
  const vertexOf = (id: Id): number => {
    const p = pts.get(id)!;
    const i = verts.findIndex((v) => Math.abs(v[0] - p.x) < TOL && Math.abs(v[1] - p.y) < TOL);
    if (i >= 0) return i;
    verts.push([p.x, p.y]);
    return verts.length - 1;
  };

  const halfEdges: HalfEdge[] = [];
  const addEdge = (from: number, to: number, seg: Segment, poly: Vec2[]) => {
    if (from === to) return;
    const ang = (p: Vec2[]) => Math.atan2(p[1][1] - p[0][1], p[1][0] - p[0][0]);
    const rpoly = [...poly].reverse();
    const fwd: HalfEdge = { from, to, angle: ang(poly), seg, poly, used: false };
    const back: HalfEdge = { from: to, to: from, angle: ang(rpoly), seg: reverseSeg(seg), poly: rpoly, used: false };
    fwd.twin = back;
    back.twin = fwd;
    halfEdges.push(fwd, back);
  };

  for (const e of sketch.entities) {
    if (e.construction) continue;
    if (e.kind === "circle") {
      const c = pts.get(e.center);
      if (!c || e.radius <= TOL) continue;
      const poly = dropLast(tessellate(e, pts, 96));
      loops.push({ segments: [{ kind: "circle", center: [c.x, c.y], r: e.radius }], poly, area: polygonArea(poly) });
    } else if (e.kind === "line") {
      const a = pts.get(e.p1);
      const b = pts.get(e.p2);
      if (!a || !b || Math.hypot(a.x - b.x, a.y - b.y) < TOL) continue;
      addEdge(vertexOf(e.p1), vertexOf(e.p2), { kind: "line", a: [a.x, a.y], b: [b.x, b.y] }, [[a.x, a.y], [b.x, b.y]]);
    } else {
      const g = arcGeom(e, pts);
      if (!g || g.r < TOL) continue;
      const poly = tessellate(e, pts, 96);
      const s = poly[0];
      const t = poly[poly.length - 1];
      addEdge(vertexOf(e.start), vertexOf(e.end), { kind: "arc", a: s, mid: arcMidpoint(g), b: t }, poly);
    }
  }

  // Remove dangling edges (vertices with one connection) until none are left.
  let alive = halfEdges.slice();
  for (;;) {
    const degree = new Map<number, number>();
    for (const h of alive) degree.set(h.from, (degree.get(h.from) ?? 0) + 1);
    const next = alive.filter((h) => (degree.get(h.from) ?? 0) > 1 && (degree.get(h.to) ?? 0) > 1);
    if (next.length === alive.length) break;
    alive = next;
  }

  // Outgoing half-edges per vertex, sorted counter-clockwise by angle.
  const out = new Map<number, HalfEdge[]>();
  for (const h of alive) {
    const list = out.get(h.from) ?? [];
    list.push(h);
    out.set(h.from, list);
  }
  for (const list of out.values()) list.sort((a, b) => a.angle - b.angle);

  // Walk faces keeping the face on the left: after arriving at v, leave on the edge
  // just clockwise of the one we came in on.
  for (const start of alive) {
    if (start.used) continue;
    const segs: Segment[] = [];
    const poly: Vec2[] = [];
    let h: HalfEdge | undefined = start;
    let guard = 0;
    while (h && !h.used && guard++ < 10000) {
      h.used = true;
      segs.push(h.seg);
      poly.push(...dropLast(h.poly));
      const list: HalfEdge[] = out.get(h.to) ?? [];
      const i: number = list.indexOf(h.twin!);
      h = list[(i - 1 + list.length) % list.length];
    }
    if (h !== start) continue;
    const area = polygonArea(poly);
    if (area > TOL) loops.push({ segments: segs, poly, area });
  }

  // Nest loops: each loop's parent is the smallest loop that contains it.
  const sorted = loops.sort((a, b) => b.area - a.area);
  const parent = sorted.map((l, i) => {
    let best = -1;
    for (let j = 0; j < i; j++) {
      if (sorted[j].area > l.area && pointInPolygon(l.poly[0], sorted[j].poly) && pointInPolygon(innerPoint(l.poly), sorted[j].poly))
        if (best === -1 || sorted[j].area < sorted[best].area) best = j;
    }
    return best;
  });
  const depth = (i: number): number => (parent[i] === -1 ? 0 : 1 + depth(parent[i]));

  const regions: Region[] = [];
  sorted.forEach((outer, i) => {
    if (depth(i) % 2 !== 0) return; // odd depth loops are holes of their parent
    const holes = sorted.filter((_, j) => parent[j] === i);
    const area = outer.area - holes.reduce((s, h) => s + h.area, 0);
    regions.push({ outer, holes, area, sample: samplePoint(outer, holes) });
  });
  // Odd-depth loops are also regions themselves (a circle inside a square is both a hole and a disk).
  sorted.forEach((loop, i) => {
    if (depth(i) % 2 === 0) return;
    const holes = sorted.filter((_, j) => parent[j] === i);
    const area = loop.area - holes.reduce((s, h) => s + h.area, 0);
    regions.push({ outer: loop, holes, area, sample: samplePoint(loop, holes) });
  });
  return regions;
}

/** A point strictly inside a simple polygon. */
function innerPoint(poly: Vec2[]): Vec2 {
  return samplePoint({ segments: [], poly, area: polygonArea(poly) }, []);
}

/** Finds a point inside the outer loop but outside every hole by scanning horizontal lines. */
export function samplePoint(outer: Loop, holes: Loop[]): Vec2 {
  const all = [outer.poly, ...holes.map((h) => h.poly)];
  const ys = outer.poly.map((p) => p[1]);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  let best: Vec2 = outer.poly[0];
  let bestWidth = -1;
  for (let k = 1; k < 16; k++) {
    const y = minY + ((maxY - minY) * k) / 16;
    const xs: number[] = [];
    for (const poly of all) {
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const [xi, yi] = poly[i];
        const [xj, yj] = poly[j];
        if (yi > y !== yj > y) xs.push(xi + ((y - yi) * (xj - xi)) / (yj - yi));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const w = xs[i + 1] - xs[i];
      if (w > bestWidth) {
        bestWidth = w;
        best = [(xs[i] + xs[i + 1]) / 2, y];
      }
    }
  }
  return best;
}

/** Regions an extrude uses: the ones containing a sample point, or all when none were picked. */
export function pickRegions(regions: Region[], samples: Vec2[]): Region[] {
  if (samples.length === 0) return regions.filter((r) => depthIsOuter(r, regions));
  return regions.filter((r) => samples.some((s) => regionContains(r, s)));
}

/** With no explicit pick, extrude top-level regions only (not disks filling holes). */
function depthIsOuter(r: Region, regions: Region[]): boolean {
  return !regions.some((o) => o !== r && o.holes.includes(r.outer));
}
