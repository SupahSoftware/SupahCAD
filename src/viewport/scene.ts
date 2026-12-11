// Builders that turn part meshes, sketches and regions into three.js objects.
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Path,
  Points,
  PointsMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from "three";
import { LineMaterial } from "three/addons/lines/LineMaterial.js";
import { LineSegments2 } from "three/addons/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/addons/lines/LineSegmentsGeometry.js";
import type { PlaneFrame, Vec2 } from "../core/model";
import type { PartMesh } from "../kernel/mesh";
import { yDir } from "../kernel/frames";
import type { Region } from "../sketch/profiles";

export const resolution = new Vector2(1, 1);

export function frameMatrix(f: PlaneFrame): Matrix4 {
  const x = new Vector3(...f.xDir);
  const y = new Vector3(...yDir(f));
  const z = new Vector3(...f.normal);
  return new Matrix4().makeBasis(x, y, z).setPosition(new Vector3(...f.origin));
}

export function fatLines(positions: Float32Array | number[], color: string, width: number, opts: { dashed?: boolean; dashSize?: number; depthTest?: boolean; opacity?: number } = {}): LineSegments2 {
  const geo = new LineSegmentsGeometry();
  geo.setPositions(positions instanceof Float32Array ? positions : new Float32Array(positions));
  const mat = new LineMaterial({
    color: new Color(color).getHex(),
    linewidth: width,
    dashed: !!opts.dashed,
    dashSize: opts.dashSize ?? 1,
    gapSize: opts.dashSize ?? 1,
    transparent: opts.opacity !== undefined && opts.opacity < 1,
    opacity: opts.opacity ?? 1,
    depthTest: opts.depthTest ?? true,
  });
  mat.resolution = resolution;
  const line = new LineSegments2(geo, mat);
  if (opts.dashed) line.computeLineDistances();
  return line;
}

/** Segment pairs for a polyline. */
export function polylineSegments(pts: Vec2[], m: Matrix4, out: number[] = []): number[] {
  const v = new Vector3();
  for (let i = 0; i + 1 < pts.length; i++) {
    for (const p of [pts[i], pts[i + 1]]) {
      v.set(p[0], p[1], 0).applyMatrix4(m);
      out.push(v.x, v.y, v.z);
    }
  }
  return out;
}

export function partObjects(mesh: PartMesh, colors: { part: string; edge: string }) {
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  geo.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
  geo.setIndex(new BufferAttribute(mesh.indices, 1));
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  const mat = new MeshStandardMaterial({
    color: colors.part,
    roughness: 0.65,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
    side: DoubleSide,
  });
  const solid = new Mesh(geo, mat);
  const edges = fatLines(mesh.edgePositions, colors.edge, 1.4);
  edges.renderOrder = 1;
  return { solid, edges };
}

/** Triangle index to B-rep face id. */
export function triangleFaces(mesh: PartMesh): Int32Array {
  const out = new Int32Array(mesh.indices.length / 3).fill(-1);
  for (const g of mesh.faceGroups) {
    for (let i = g.start / 3; i < (g.start + g.count) / 3; i++) out[i] = g.faceId;
  }
  return out;
}

export function faceHighlight(mesh: PartMesh, faceId: number, color: string, opacity = 0.55): Mesh | null {
  const g = mesh.faceGroups.find((x) => x.faceId === faceId);
  if (!g) return null;
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(mesh.positions, 3));
  geo.setIndex(new BufferAttribute(mesh.indices.slice(g.start, g.start + g.count), 1));
  const mat = new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide });
  const m = new Mesh(geo, mat);
  m.renderOrder = 2;
  return m;
}

export function edgeHighlight(mesh: PartMesh, edgeId: number, color: string, width = 4): LineSegments2 | null {
  const g = mesh.edgeGroups.find((x) => x.edgeId === edgeId);
  if (!g) return null;
  const line = fatLines(mesh.edgePositions.slice(g.start * 3, (g.start + g.count) * 3), color, width, { depthTest: false });
  line.renderOrder = 5;
  return line;
}

export function regionMesh(region: Region, frame: PlaneFrame, color: string, opacity: number): Mesh {
  const shape = new Shape(region.outer.poly.map(([x, y]) => new Vector2(x, y)));
  for (const h of region.holes) shape.holes.push(new Path(h.poly.map(([x, y]) => new Vector2(x, y))));
  const geo = new ShapeGeometry(shape);
  geo.applyMatrix4(frameMatrix(frame));
  const mat = new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: DoubleSide });
  const m = new Mesh(geo, mat);
  m.renderOrder = 3;
  return m;
}

export function pointsObject(positions: number[], color: string, size = 7): Points {
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  const mat = new PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false });
  const p = new Points(geo, mat);
  p.renderOrder = 6;
  return p;
}

export function disposeTree(obj: Object3D) {
  obj.traverse((o) => {
    const any = o as Object3D & { geometry?: BufferGeometry; material?: Material | Material[] };
    any.geometry?.dispose();
    const m = any.material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
}

export function cssColor(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}
