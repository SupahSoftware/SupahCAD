// Turns a solid into triangle and edge buffers for the viewport and for export.
import type { Shape3D } from "replicad";
import type { Vec3 } from "../core/model";
import { faceFrame } from "./frames";

export interface PartMesh {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  /** Triangle ranges (in index units) belonging to each B-rep face. */
  faceGroups: { start: number; count: number; faceId: number }[];
  /** Line segment pairs for edges. */
  edgePositions: Float32Array;
  /** Vertex ranges in edgePositions per B-rep edge (edgePositions holds segment pairs). */
  edgeGroups: { start: number; count: number; edgeId: number }[];
}

export function meshShape(shape: Shape3D, quality = 1): PartMesh {
  const diag = (() => {
    const [a, b] = shape.boundingBox.bounds;
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
  })();
  const tolerance = (diag / 2000) * quality;
  const m = shape.mesh({ tolerance, angularTolerance: 0.2 });
  const e = shape.meshEdges({ tolerance, angularTolerance: 0.2 });
  // replicad labels groups with hash codes; map them to indices into shape.faces / shape.edges.
  const faceIndex = new Map(shape.faces.map((f, i) => [f.hashCode, i]));
  const edgeIndex = new Map(shape.edges.map((x, i) => [x.hashCode, i]));
  // meshEdges gives polylines per edge; convert to segment pairs for LineSegments.
  const seg: number[] = [];
  const edgeGroups: PartMesh["edgeGroups"] = [];
  for (const g of e.edgeGroups) {
    const start = seg.length / 3;
    for (let i = g.start; i + 1 < g.start + g.count; i++) {
      seg.push(e.lines[i * 3], e.lines[i * 3 + 1], e.lines[i * 3 + 2]);
      seg.push(e.lines[(i + 1) * 3], e.lines[(i + 1) * 3 + 1], e.lines[(i + 1) * 3 + 2]);
    }
    edgeGroups.push({ start, count: seg.length / 3 - start, edgeId: edgeIndex.get(g.edgeId) ?? -1 });
  }
  return {
    positions: new Float32Array(m.vertices),
    normals: new Float32Array(m.normals),
    indices: new Uint32Array(m.triangles),
    faceGroups: m.faceGroups.map((g) => ({ ...g, faceId: faceIndex.get(g.faceId) ?? -1 })),
    edgePositions: new Float32Array(seg),
    edgeGroups,
  };
}

export interface FaceInfo {
  planar: boolean;
  normal: Vec3;
  center: Vec3;
}

/** Details of a B-rep face, for sketch and hole placement. */
export function faceInfo(shape: Shape3D, faceId: number, at?: Vec3): FaceInfo | null {
  const face = shape.faces[faceId];
  if (!face) return null;
  const c = face.center;
  const n = face.normalAt(at ?? [c.x, c.y, c.z]);
  return { planar: face.geomType === "PLANE", normal: [n.x, n.y, n.z], center: [c.x, c.y, c.z] };
}

export function sketchFrameForFace(shape: Shape3D, faceId: number, at: Vec3) {
  const info = faceInfo(shape, faceId, at);
  if (!info || !info.planar) return null;
  return faceFrame(at, info.normal);
}
