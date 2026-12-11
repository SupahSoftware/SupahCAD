import { describe, expect, it } from "vitest";
import { Quaternion, Vector3 } from "three";
import { arcballRotation, grabPoint, rotateCamera, sphereHit } from "./arcball";
import { viewQuaternion } from "./navCube";

const ray = (x: number, y: number) => ({ origin: new Vector3(x, y, 100), dir: new Vector3(0, 0, -1) });

describe("arcball", () => {
  it("hits the front of the ball", () => {
    const p = sphereHit(ray(3, 0), 5);
    expect(p.x).toBeCloseTo(3);
    expect(p.z).toBeCloseTo(4);
  });

  it("clamps to the ball's edge when the cursor goes past it", () => {
    const p = sphereHit(ray(50, 0), 5);
    expect(p.length()).toBeCloseTo(5);
    expect(p.x).toBeCloseTo(5);
  });

  it("keeps the grabbed point under the cursor (orthographic camera looking down -Z)", () => {
    const g0 = sphereHit(ray(1, 1), 10);
    const r = arcballRotation(g0, ray(4, -2));
    const moved = g0.clone().applyQuaternion(r);
    // The rotated grab point sits on the new cursor ray.
    expect(moved.x).toBeCloseTo(4);
    expect(moved.y).toBeCloseTo(-2);
    expect(moved.length()).toBeCloseTo(10);
  });

  it("pivots about the origin, not about the grabbed point", () => {
    const g0 = new Vector3(0, 0, 10);
    const r = arcballRotation(g0, ray(5, 0));
    expect(new Vector3(0, 0, 0).applyQuaternion(r).length()).toBe(0);
  });

  it("uses the plane through the origin when nothing is under the cursor", () => {
    const g = grabPoint(ray(7, 3), null, 1);
    expect(g.z).toBeCloseTo(0);
    expect(g.x).toBeCloseTo(7);
  });

  it("pushes grab points near the origin onto a usable ball", () => {
    expect(grabPoint(ray(0.1, 0), null, 5).length()).toBeCloseTo(5);
  });

  it("moves the camera opposite to the world rotation", () => {
    const pos = new Vector3(0, 0, 100);
    const q = new Quaternion();
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    const cam = rotateCamera(pos, q, turn);
    // Rotating the world +90° about Y is the same as the camera going -90° about Y.
    expect(cam.position.x).toBeCloseTo(-100);
    expect(cam.position.z).toBeCloseTo(0);
    const fwd = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    expect(fwd.x).toBeCloseTo(1);
  });
});

describe("viewQuaternion", () => {
  const axes = (q: Quaternion) => ({
    right: new Vector3(1, 0, 0).applyQuaternion(q),
    up: new Vector3(0, 1, 0).applyQuaternion(q),
    fwd: new Vector3(0, 0, -1).applyQuaternion(q),
  });

  it("front view looks along +Y with X right and Z up", () => {
    const a = axes(viewQuaternion(new Vector3(0, -1, 0)));
    expect(a.fwd.y).toBeCloseTo(1);
    expect(a.right.x).toBeCloseTo(1);
    expect(a.up.z).toBeCloseTo(1);
  });

  it("top and bottom keep X to the right", () => {
    expect(axes(viewQuaternion(new Vector3(0, 0, 1))).right.x).toBeCloseTo(1);
    expect(axes(viewQuaternion(new Vector3(0, 0, -1))).right.x).toBeCloseTo(1);
  });

  it("isometric keeps Z pointing up the screen", () => {
    const a = axes(viewQuaternion(new Vector3(1, -1, 1)));
    expect(a.up.z).toBeGreaterThan(0.5);
    expect(a.right.z).toBeCloseTo(0);
  });
});
