// The SupahCAD document: an ordered list of features. Each feature is rebuilt in order,
// so editing an early one updates everything after it.
import type { Angle, Length } from "./units";

export type Id = string;
export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/** A plane in world space. yDir is normal × xDir. All values in mm. */
export interface PlaneFrame {
  origin: Vec3;
  xDir: Vec3;
  normal: Vec3;
}

export type StdPlane = "XY" | "YZ" | "ZX";

export type SketchPlaneRef =
  | { kind: "std"; name: StdPlane }
  | { kind: "face"; frame: PlaneFrame };

// ---------- Sketch geometry (sketch-local mm) ----------

export interface SketchPoint {
  id: Id;
  x: number;
  y: number;
}

export interface SketchLine {
  id: Id;
  kind: "line";
  p1: Id;
  p2: Id;
  construction?: boolean;
}

export interface SketchCircle {
  id: Id;
  kind: "circle";
  center: Id;
  radius: number;
  construction?: boolean;
}

/** Counter-clockwise arc from start to end around center. */
export interface SketchArc {
  id: Id;
  kind: "arc";
  center: Id;
  start: Id;
  end: Id;
  construction?: boolean;
}

export type SketchEntity = SketchLine | SketchCircle | SketchArc;

/** Where a dimension's label sits, in sketch coordinates. */
export type LabelPos = Vec2;

export type SketchConstraint =
  | { id: Id; kind: "coincident"; a: Id; b: Id }
  | { id: Id; kind: "pointOnLine"; point: Id; line: Id }
  | { id: Id; kind: "pointOnCurve"; point: Id; curve: Id }
  | { id: Id; kind: "midpoint"; point: Id; line: Id }
  | { id: Id; kind: "horizontal"; line: Id }
  | { id: Id; kind: "vertical"; line: Id }
  | { id: Id; kind: "horizontalPoints"; a: Id; b: Id }
  | { id: Id; kind: "verticalPoints"; a: Id; b: Id }
  | { id: Id; kind: "parallel"; a: Id; b: Id }
  | { id: Id; kind: "perpendicular"; a: Id; b: Id }
  | { id: Id; kind: "equal"; a: Id; b: Id }
  | { id: Id; kind: "tangent"; a: Id; b: Id }
  | { id: Id; kind: "fix"; point: Id }
  | { id: Id; kind: "distance"; a: Id; b: Id; value: Length; label?: LabelPos }
  | { id: Id; kind: "length"; line: Id; value: Length; label?: LabelPos }
  | { id: Id; kind: "radius"; curve: Id; value: Length; label?: LabelPos }
  | { id: Id; kind: "diameter"; curve: Id; value: Length; label?: LabelPos }
  | { id: Id; kind: "angle"; a: Id; b: Id; value: Angle; label?: LabelPos };

export type ConstraintKind = SketchConstraint["kind"];
/** A constraint before it gets an id (Omit that keeps the union intact). */
export type NewConstraint = SketchConstraint extends infer C ? (C extends unknown ? Omit<C, "id"> : never) : never;
export type DimensionConstraint = Extract<SketchConstraint, { value: unknown }>;

export const ORIGIN_POINT: Id = "origin";

// ---------- Features ----------

interface FeatureBase {
  id: Id;
  name: string;
  suppressed?: boolean;
}

export interface SketchFeature extends FeatureBase {
  type: "sketch";
  plane: SketchPlaneRef;
  points: SketchPoint[];
  entities: SketchEntity[];
  constraints: SketchConstraint[];
}

export type BooleanOp = "add" | "remove" | "intersect";
export type ExtrudeDirection = "oneSide" | "symmetric";

export interface ExtrudeFeature extends FeatureBase {
  type: "extrude";
  sketchId: Id;
  /** Sample points (sketch coords) picking which closed regions to extrude. Empty = all. */
  regions: Vec2[];
  distance: Length;
  direction: ExtrudeDirection;
  flip: boolean;
  operation: BooleanOp;
}

/** Identifies an edge by geometry, so it can be found again after upstream edits. */
export interface EdgeRef {
  mid: Vec3;
  start: Vec3;
  end: Vec3;
}

export type ChamferMode = "equal" | "twoDistances" | "distanceAngle";

export interface ChamferFeature extends FeatureBase {
  type: "chamfer";
  edges: EdgeRef[];
  mode: ChamferMode;
  distance: Length;
  distance2: Length;
  angle: Angle;
  flip: boolean;
}

export interface FilletFeature extends FeatureBase {
  type: "fillet";
  edges: EdgeRef[];
  radius: Length;
}

export type HoleType = "simple" | "counterbore" | "countersink";
export type HoleEnd = "blind" | "through";

/** A hole location: a point on a face and the face's outward normal. */
export interface HolePlacement {
  point: Vec3;
  normal: Vec3;
}

export interface HoleFeature extends FeatureBase {
  type: "hole";
  placements: HolePlacement[];
  holeType: HoleType;
  end: HoleEnd;
  diameter: Length;
  depth: Length;
  /** Drill point angle for blind holes. 180 = flat bottom. */
  tipAngle: Angle;
  cboreDiameter: Length;
  cboreDepth: Length;
  csinkDiameter: Length;
  csinkAngle: Angle;
}

export type SolidFeature = ExtrudeFeature | ChamferFeature | FilletFeature | HoleFeature;
export type Feature = SketchFeature | SolidFeature;
export type FeatureType = Feature["type"];

export interface CameraState {
  position: Vec3;
  quaternion: [number, number, number, number];
  /** World mm per screen pixel. */
  scale: number;
}

export interface CadDocument {
  format: "supahcad";
  version: 1;
  id: string;
  name: string;
  createdAt: string;
  modifiedAt: string;
  features: Feature[];
  camera?: CameraState;
  /** Small PNG data URL used by the lobby. */
  thumbnail?: string;
}

export const FORMAT_VERSION = 1 as const;

export const FEATURE_LABELS: Record<FeatureType, string> = {
  sketch: "Sketch",
  extrude: "Extrude",
  chamfer: "Chamfer",
  fillet: "Fillet",
  hole: "Hole",
};

export function newId(): Id {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

export function newUuid(): string {
  return crypto.randomUUID();
}

export function createDocument(now = new Date()): CadDocument {
  return {
    format: "supahcad",
    version: FORMAT_VERSION,
    id: newUuid(),
    name: "Untitled part",
    createdAt: now.toISOString(),
    modifiedAt: now.toISOString(),
    features: [],
  };
}

/** Next free "Sketch 3" style name. */
export function nextFeatureName(features: Feature[], type: FeatureType): string {
  const base = FEATURE_LABELS[type];
  let max = 0;
  for (const f of features) {
    const m = new RegExp(`^${base} (\\d+)$`).exec(f.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${base} ${max + 1}`;
}

export function findFeature(doc: CadDocument, id: Id): Feature | undefined {
  return doc.features.find((f) => f.id === id);
}

export function stdPlaneFrame(name: StdPlane): PlaneFrame {
  switch (name) {
    case "XY":
      return { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, 0, 1] };
    case "YZ":
      return { origin: [0, 0, 0], xDir: [0, 1, 0], normal: [1, 0, 0] };
    case "ZX":
      // Front view: X to the right, Z up, looking along +Y.
      return { origin: [0, 0, 0], xDir: [1, 0, 0], normal: [0, -1, 0] };
  }
}

export const STD_PLANE_LABELS: Record<StdPlane, string> = {
  XY: "XY (Top)",
  YZ: "YZ (Right)",
  ZX: "ZX (Front)",
};

export function planeFrameOf(ref: SketchPlaneRef): PlaneFrame {
  return ref.kind === "std" ? stdPlaneFrame(ref.name) : ref.frame;
}

export function createSketch(features: Feature[], plane: SketchPlaneRef): SketchFeature {
  return {
    id: newId(),
    type: "sketch",
    name: nextFeatureName(features, "sketch"),
    plane,
    points: [{ id: ORIGIN_POINT, x: 0, y: 0 }],
    entities: [],
    constraints: [{ id: newId(), kind: "fix", point: ORIGIN_POINT }],
  };
}

/** Features that reference the given feature (only extrudes reference sketches today). */
export function dependentsOf(features: Feature[], id: Id): Feature[] {
  return features.filter((f) => f.type === "extrude" && f.sketchId === id);
}
