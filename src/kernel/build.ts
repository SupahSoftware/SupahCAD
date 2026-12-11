// Rebuilds the feature list into a solid, in order. Results are cached per feature so
// editing feature N only recomputes N and what comes after it.
import {
  addHolesInFace,
  assembleWire,
  basicFaceExtrusion,
  makeCircle,
  makeFace,
  makeLine,
  makeThreePointArc,
  revolution,
  Vector,
  type Edge,
  type Face,
  type Shape3D,
} from "replicad";
import type {
  ChamferFeature,
  EdgeRef,
  ExtrudeFeature,
  Feature,
  FilletFeature,
  HoleFeature,
  Id,
  PlaneFrame,
  SketchFeature,
  Vec2,
  Vec3,
} from "../core/model";
import { planeFrameOf } from "../core/model";
import { toMm, toRad } from "../core/units";
import { findRegions, pickRegions, type Loop, type Region, type Segment } from "../sketch/profiles";
import { add, distance, normalize, perpendicular, scale, toWorld } from "./frames";

export interface FeatureResult {
  featureId: Id;
  error?: string;
  /** Sketches: the plane and closed regions. */
  frame?: PlaneFrame;
  regions?: Region[];
  /** The part after this feature (null until something solid exists). */
  shape: Shape3D | null;
}

const v3 = (v: { x: number; y: number; z: number }): Vec3 => [v.x, v.y, v.z];

function errorText(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message && !/^\d+$/.test(e.message)) return `${fallback} (${e.message})`;
  return fallback;
}

function segmentEdges(frame: PlaneFrame, s: Segment): Edge[] {
  const w = (p: Vec2) => toWorld(frame, p);
  if (s.kind === "line") return [makeLine(w(s.a), w(s.b))];
  if (s.kind === "arc") return [makeThreePointArc(w(s.a), w(s.mid), w(s.b))];
  return [makeCircle(s.r, w(s.center), frame.normal)];
}

function loopWire(frame: PlaneFrame, loop: Loop) {
  return assembleWire(loop.segments.flatMap((s) => segmentEdges(frame, s)));
}

export function regionFace(frame: PlaneFrame, region: Region): Face {
  const outer = makeFace(loopWire(frame, region.outer));
  if (region.holes.length === 0) return outer;
  // addHolesInFace fixes hole wire orientation; makeFace(outer, holes) does not.
  return addHolesInFace(outer, region.holes.map((h) => loopWire(frame, h)));
}

function bboxDiagonal(shape: Shape3D): number {
  const b = shape.boundingBox;
  const [min, max] = b.bounds;
  return Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
}

export function edgeRefOf(edge: Edge): EdgeRef {
  return { mid: v3(edge.pointAt(0.5)), start: v3(edge.startPoint), end: v3(edge.endPoint) };
}

/** Distance between an edge and a stored reference: midpoints plus the closer endpoint pairing. */
function edgeScore(ref: EdgeRef, e: EdgeRef): number {
  const ends = Math.min(
    distance(ref.start, e.start) + distance(ref.end, e.end),
    distance(ref.start, e.end) + distance(ref.end, e.start),
  );
  return distance(ref.mid, e.mid) + 0.5 * ends;
}

/**
 * Finds the current edges that best match stored references. Returns the matched edges'
 * midpoints (stable keys) and how many references could not be found.
 */
export function matchEdges(shape: Shape3D, refs: EdgeRef[]): { mids: Vec3[]; missing: number } {
  const edges = shape.edges.map(edgeRefOf);
  // Generous on purpose: upstream edits move edges, and the closest edge is usually the one meant.
  const tolerance = Math.max(1e-3, bboxDiagonal(shape));
  const mids: Vec3[] = [];
  let missing = 0;
  for (const ref of refs) {
    let best = -1;
    let bestScore = Infinity;
    edges.forEach((e, i) => {
      const s = edgeScore(ref, e);
      if (s < bestScore) {
        bestScore = s;
        best = i;
      }
    });
    if (best === -1 || bestScore > tolerance) missing++;
    else if (!mids.some((m) => distance(m, edges[best].mid) < 1e-9)) mids.push(edges[best].mid);
  }
  return { mids, missing };
}

function isMatched(e: Edge, mids: Vec3[]): boolean {
  const m = v3(e.pointAt(0.5));
  return mids.some((x) => distance(x, m) < 1e-7);
}

function buildExtrude(f: ExtrudeFeature, sketch: FeatureResult | undefined, prev: Shape3D | null): Shape3D {
  if (!f.sketchId) throw new Error("Pick a sketch to extrude");
  if (!sketch || !sketch.frame || !sketch.regions) throw new Error("Its sketch was deleted");
  if (sketch.error) throw new Error("Its sketch has an error");
  const regions = pickRegions(sketch.regions, f.regions);
  if (regions.length === 0) throw new Error("The sketch has no closed shapes to extrude");
  const d = toMm(f.distance);
  if (!(d > 0)) throw new Error("Distance must be more than zero");
  const frame = sketch.frame;
  const dir = normalize(f.flip ? scale(frame.normal, -1) : frame.normal);
  let tool: Shape3D | null = null;
  for (const r of regions) {
    let face = regionFace(frame, r);
    if (f.direction === "symmetric") face = face.translate(scale(dir, -d / 2));
    const solid = basicFaceExtrusion(face, new Vector(scale(dir, d)));
    tool = tool ? tool.fuse(solid) : solid;
  }
  if (!tool) throw new Error("Nothing to extrude");
  if (!prev) {
    if (f.operation !== "add") throw new Error("There is no part yet to remove from or intersect with");
    return tool;
  }
  if (f.operation === "add") return prev.fuse(tool);
  if (f.operation === "remove") return prev.cut(tool);
  return prev.intersect(tool);
}

function requireShape(prev: Shape3D | null, what: string): Shape3D {
  if (!prev) throw new Error(`There is no part to ${what} yet`);
  return prev;
}

function buildFillet(f: FilletFeature, prev: Shape3D | null): Shape3D {
  const shape = requireShape(prev, "fillet");
  if (f.edges.length === 0) throw new Error("Pick at least one edge");
  const r = toMm(f.radius);
  if (!(r > 0)) throw new Error("Radius must be more than zero");
  const { mids, missing } = matchEdges(shape, f.edges);
  if (missing) throw new Error(`${missing} edge${missing > 1 ? "s" : ""} no longer exist`);
  try {
    return shape.fillet((e) => (isMatched(e, mids) ? r : null));
  } catch (e) {
    throw new Error(errorText(e, "The fillet could not be made. Try a smaller radius"));
  }
}

function adjacentFaces(shape: Shape3D, edge: Edge): Face[] {
  return shape.faces.filter((face) => face.edges.some((fe) => fe.isSame(edge)));
}

function buildChamfer(f: ChamferFeature, prev: Shape3D | null): Shape3D {
  const shape = requireShape(prev, "chamfer");
  if (f.edges.length === 0) throw new Error("Pick at least one edge");
  const d1 = toMm(f.distance);
  if (!(d1 > 0)) throw new Error("Distance must be more than zero");
  const { mids, missing } = matchEdges(shape, f.edges);
  if (missing) throw new Error(`${missing} edge${missing > 1 ? "s" : ""} no longer exist`);
  try {
    if (f.mode === "equal") return shape.chamfer((e) => (isMatched(e, mids) ? d1 : null));
    return shape.chamfer((e) => {
      if (!isMatched(e, mids)) return null;
      const faces = adjacentFaces(shape, e);
      const face = faces[f.flip ? 1 : 0] ?? faces[0];
      if (!face) return d1;
      const selectedFace = (finder: import("replicad").FaceFinder) => finder.inList([face]);
      if (f.mode === "twoDistances") return { distances: [d1, toMm(f.distance2)], selectedFace };
      return { distance: d1, angle: (toRad(f.angle) * 180) / Math.PI, selectedFace };
    });
  } catch (e) {
    throw new Error(errorText(e, "The chamfer could not be made. Try a smaller distance"));
  }
}

/** The (radius, depth) outline of one hole, revolved around its axis to make the cutter. */
export function holeProfile(f: HoleFeature, throughDepth: number): Vec2[] {
  const r = toMm(f.diameter) / 2;
  if (!(r > 0)) throw new Error("Diameter must be more than zero");
  const depth = f.end === "through" ? throughDepth : toMm(f.depth);
  if (!(depth > 0)) throw new Error("Depth must be more than zero");
  const lift = Math.max(0.01, throughDepth * 1e-3);
  const pts: Vec2[] = [[0, -lift]];
  if (f.holeType === "counterbore") {
    const cr = toMm(f.cboreDiameter) / 2;
    const cd = toMm(f.cboreDepth);
    if (!(cr > r)) throw new Error("Counterbore diameter must be bigger than the hole");
    if (!(cd > 0) || cd >= depth) throw new Error("Counterbore depth must be between zero and the hole depth");
    pts.push([cr, -lift], [cr, cd], [r, cd]);
  } else if (f.holeType === "countersink") {
    const sr = toMm(f.csinkDiameter) / 2;
    const half = toRad(f.csinkAngle) / 2;
    if (!(sr > r)) throw new Error("Countersink diameter must be bigger than the hole");
    if (!(half > 0 && half < Math.PI / 2)) throw new Error("Countersink angle must be between 0° and 180°");
    const sinkDepth = (sr - r) / Math.tan(half);
    if (sinkDepth >= depth) throw new Error("The countersink is deeper than the hole");
    pts.push([sr, -lift], [sr, 0], [r, sinkDepth]);
  } else {
    pts.push([r, -lift]);
  }
  pts.push([r, depth]);
  const tipHalf = toRad(f.tipAngle) / 2;
  if (f.end === "blind" && tipHalf > 0 && tipHalf < Math.PI / 2 - 1e-6) {
    pts.push([0, depth + r / Math.tan(tipHalf)]);
  } else {
    pts.push([0, depth]);
  }
  return pts;
}

function buildHole(f: HoleFeature, prev: Shape3D | null): Shape3D {
  const shape = requireShape(prev, "put a hole in");
  if (f.placements.length === 0) throw new Error("Click a face to place the hole");
  const through = bboxDiagonal(shape) * 2 + 1;
  const profile = holeProfile(f, through);
  let cutter: Shape3D | null = null;
  for (const p of f.placements) {
    const axis = normalize(scale(p.normal, -1));
    const u = perpendicular(axis);
    const world = profile.map(([r, t]) => add(p.point, add(scale(u, r), scale(axis, t))));
    const edges = world.map((w, i) => makeLine(w, world[(i + 1) % world.length]));
    const face = makeFace(assembleWire(edges));
    const tool = revolution(face, p.point, axis, 360);
    cutter = cutter ? cutter.fuse(tool) : tool;
  }
  return shape.cut(cutter!);
}

function buildSketch(f: SketchFeature): FeatureResult {
  return { featureId: f.id, frame: planeFrameOf(f.plane), regions: findRegions(f), shape: null };
}

export class Rebuilder {
  private keys: string[] = [];
  private results: FeatureResult[] = [];

  /** Rebuilds what changed since last time and returns one result per feature. */
  rebuild(features: Feature[]): FeatureResult[] {
    const keys = features.map((f) => JSON.stringify(f));
    let first = 0;
    while (first < keys.length && first < this.keys.length && keys[first] === this.keys[first]) first++;
    const results = this.results.slice(0, first);
    for (let i = first; i < features.length; i++) {
      results.push(this.buildOne(features[i], results));
    }
    this.keys = keys;
    this.results = results;
    return results;
  }

  private buildOne(f: Feature, done: FeatureResult[]): FeatureResult {
    const prev = [...done].reverse().find((r) => r.shape)?.shape ?? null;
    if (f.suppressed) return { featureId: f.id, shape: prev };
    try {
      switch (f.type) {
        case "sketch": {
          const r = buildSketch(f);
          return { ...r, shape: prev };
        }
        case "extrude":
          return { featureId: f.id, shape: buildExtrude(f, done.find((r) => r.featureId === f.sketchId), prev) };
        case "fillet":
          return { featureId: f.id, shape: buildFillet(f, prev) };
        case "chamfer":
          return { featureId: f.id, shape: buildChamfer(f, prev) };
        case "hole":
          return { featureId: f.id, shape: buildHole(f, prev) };
      }
    } catch (e) {
      return { featureId: f.id, shape: prev, error: e instanceof Error ? e.message : String(e) };
    }
  }

  reset(): void {
    this.keys = [];
    this.results = [];
  }
}

/** The finished part: the last solid any feature produced. */
export function finalShape(results: FeatureResult[]): Shape3D | null {
  return [...results].reverse().find((r) => r.shape)?.shape ?? null;
}
