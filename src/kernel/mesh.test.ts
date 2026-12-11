import { beforeAll, describe, expect, it } from "vitest";
import { makeBox } from "replicad";
import { initKernel } from "./occ";
import { faceInfo, meshShape, sketchFrameForFace } from "./mesh";
import { toBinaryStl, toObj } from "./exporters";
import { faceFrame, toLocal, toWorld } from "./frames";

beforeAll(() => initKernel());

describe("meshShape", () => {
  it("groups triangles by face and lines by edge, matching the shape's face and edge order", () => {
    const box = makeBox([0, 0, 0], [10, 20, 30]);
    const m = meshShape(box);
    expect(m.faceGroups).toHaveLength(6);
    expect(m.edgeGroups).toHaveLength(12);
    // Each face group's first triangle lies on the plane of the face with the same id.
    for (const g of m.faceGroups) {
      const info = faceInfo(box, g.faceId)!;
      const vi = m.indices[g.start];
      const v: [number, number, number] = [m.positions[vi * 3], m.positions[vi * 3 + 1], m.positions[vi * 3 + 2]];
      const d = (v[0] - info.center[0]) * info.normal[0] + (v[1] - info.center[1]) * info.normal[1] + (v[2] - info.center[2]) * info.normal[2];
      expect(Math.abs(d)).toBeLessThan(1e-6);
    }
    // Each edge group's segments lie on the edge with the same id.
    for (const g of m.edgeGroups) {
      const e = box.edges[g.edgeId];
      const mid = e.pointAt(0.5);
      const s = g.start * 3;
      const a = [m.edgePositions[s], m.edgePositions[s + 1], m.edgePositions[s + 2]];
      const b = [m.edgePositions[s + 3], m.edgePositions[s + 4], m.edgePositions[s + 5]];
      // Midpoint of a straight edge is on the segment between its first two points.
      const t = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      expect(Math.hypot(t[0] - mid.x, t[1] - mid.y, t[2] - mid.z)).toBeLessThan(1e-6);
    }
  });

  it("gives a sketch frame for planar faces only", () => {
    const box = makeBox([0, 0, 0], [10, 10, 10]);
    const top = box.faces.findIndex((f) => f.center.z > 9.9);
    const frame = sketchFrameForFace(box, top, [5, 5, 10])!;
    expect(frame.normal[2]).toBeCloseTo(1);
    expect(frame.origin).toEqual([0, 0, 10]);
  });
});

describe("frames", () => {
  it("round trips local and world coordinates on a tilted face", () => {
    const f = faceFrame([1, 2, 3], [1, 1, 1]);
    const w = toWorld(f, [3, -4]);
    const [u, v] = toLocal(f, w);
    expect(u).toBeCloseTo(3);
    expect(v).toBeCloseTo(-4);
  });
});

describe("exporters", () => {
  const tri = {
    positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    indices: new Uint32Array([0, 1, 2]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  };

  it("writes binary STL", () => {
    const stl = toBinaryStl(tri);
    expect(stl.byteLength).toBe(84 + 50);
    const view = new DataView(stl.buffer);
    expect(view.getUint32(80, true)).toBe(1);
    expect(view.getFloat32(84 + 8, true)).toBeCloseTo(1); // normal z
    expect(view.getFloat32(84 + 24, true)).toBeCloseTo(1); // second vertex x
  });

  it("writes OBJ with 1-based indices", () => {
    const obj = toObj(tri, "my part");
    expect(obj).toContain("o my_part");
    expect(obj).toContain("v 1 0 0");
    expect(obj).toContain("f 1//1 2//2 3//3");
  });
});
