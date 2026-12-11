// Plane frame math shared by the kernel and the viewport (pure, no OCCT).
import type { PlaneFrame, Vec2, Vec3 } from "../core/model";

export const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a);
  return l < 1e-15 ? [0, 0, 0] : scale(a, 1 / l);
};
export const distance = (a: Vec3, b: Vec3): number => length(sub(a, b));

export function yDir(f: PlaneFrame): Vec3 {
  return cross(f.normal, f.xDir);
}

export function toWorld(f: PlaneFrame, p: Vec2): Vec3 {
  return add(f.origin, add(scale(f.xDir, p[0]), scale(yDir(f), p[1])));
}

export function toLocal(f: PlaneFrame, p: Vec3): Vec2 {
  const d = sub(p, f.origin);
  return [dot(d, f.xDir), dot(d, yDir(f))];
}

/** Any unit vector perpendicular to n. */
export function perpendicular(n: Vec3): Vec3 {
  const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const least = axes.reduce((best, a) => (Math.abs(dot(a, n)) < Math.abs(dot(best, n)) ? a : best));
  return normalize(sub(least, scale(n, dot(least, n))));
}

/**
 * Sketch frame for a planar face: the face normal, the origin projected onto the plane,
 * and an x axis taken from the world axis that lies most within the plane. This keeps
 * face sketches lined up with the world, like the standard planes.
 */
export function faceFrame(pointOnFace: Vec3, normal: Vec3): PlaneFrame {
  const n = normalize(normal);
  const origin = sub([0, 0, 0], scale(n, -dot(pointOnFace, n)));
  const axes: Vec3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  // Prefer world X, then Y, then Z, skipping axes nearly parallel to the normal.
  const pick = axes.find((a) => Math.abs(dot(a, n)) < 0.9) ?? perpendicular(n);
  const xDir = normalize(sub(pick, scale(n, dot(pick, n))));
  return { origin: origin.map((v) => (Math.abs(v) < 1e-12 ? 0 : v)) as Vec3, xDir, normal: n };
}
