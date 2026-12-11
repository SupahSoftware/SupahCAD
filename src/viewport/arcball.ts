// Middle-mouse rotation: a broomstick runs from the world origin to the point you grabbed.
// Dragging moves the end of the stick so the grabbed point stays under the cursor, which
// spins the world (a ball) around the origin.
import { Quaternion, Vector3 } from "three";

export interface Ray {
  origin: Vector3;
  dir: Vector3;
}

/**
 * Where the ray meets a sphere of the given radius around the origin, on the side facing
 * the ray's origin. When the ray misses, the closest point on the sphere to the ray is used
 * so the drag keeps working past the ball's edge.
 */
export function sphereHit(ray: Ray, radius: number): Vector3 {
  const d = ray.dir.clone().normalize();
  const o = ray.origin;
  const b = o.dot(d);
  const c = o.lengthSq() - radius * radius;
  const disc = b * b - c;
  if (disc >= 0) {
    const t = -b - Math.sqrt(disc);
    return o.clone().addScaledVector(d, t);
  }
  const closest = o.clone().addScaledVector(d, -b);
  return closest.setLength(radius);
}

/** The rotation that carries the grabbed point g0 to where the cursor ray now meets the ball. */
export function arcballRotation(g0: Vector3, ray: Ray): Quaternion {
  const r = g0.length();
  const g1 = sphereHit(ray, r);
  return new Quaternion().setFromUnitVectors(g0.clone().normalize(), g1.normalize());
}

/**
 * Picks the grab point. If the cursor is over the part, that point; otherwise the point on
 * the plane through the origin facing the camera. Points too close to the origin are pushed
 * out onto a ball of minRadius so the rotation stays controllable.
 */
export function grabPoint(ray: Ray, hit: Vector3 | null, minRadius: number): Vector3 {
  let g = hit?.clone();
  if (!g) {
    const d = ray.dir.clone().normalize();
    // Plane through origin with normal d: t where (o + t d)·d = 0.
    g = ray.origin.clone().addScaledVector(d, -ray.origin.dot(d));
  }
  if (g.length() < minRadius) g = sphereHit(ray, minRadius);
  return g;
}

/** Applies a world rotation R to a camera by moving the camera the opposite way around the origin. */
export function rotateCamera(position: Vector3, quaternion: Quaternion, worldRotation: Quaternion) {
  const inv = worldRotation.clone().invert();
  return {
    position: position.clone().applyQuaternion(inv),
    quaternion: inv.multiply(quaternion),
  };
}
