import { beforeAll, describe, expect, it } from "vitest";
import { measureVolume } from "replicad";
import {
  createSketch,
  type ChamferFeature,
  type ExtrudeFeature,
  type Feature,
  type FilletFeature,
  type HoleFeature,
  type SketchFeature,
} from "../core/model";
import { deg, len } from "../core/units";
import { initKernel } from "./occ";
import { edgeRefOf, finalShape, holeProfile, Rebuilder } from "./build";
import { faceFrame } from "./frames";

beforeAll(() => initKernel());

function rectSketch(w: number, h: number, plane: SketchFeature["plane"] = { kind: "std", name: "XY" }, id = "s1") {
  const s = createSketch([], plane);
  s.id = id;
  s.points.push({ id: "p0", x: 0, y: 0 }, { id: "p1", x: w, y: 0 }, { id: "p2", x: w, y: h }, { id: "p3", x: 0, y: h });
  for (let i = 0; i < 4; i++) s.entities.push({ id: `l${i}`, kind: "line", p1: `p${i}`, p2: `p${(i + 1) % 4}` });
  return s;
}

function extrude(over: Partial<ExtrudeFeature> = {}): ExtrudeFeature {
  return {
    id: "e1", type: "extrude", name: "Extrude 1", sketchId: "s1", regions: [],
    distance: len(5, "mm"), direction: "oneSide", flip: false, operation: "add", ...over,
  };
}

const volume = (features: Feature[]) => {
  const results = new Rebuilder().rebuild(features);
  const errors = results.filter((r) => r.error).map((r) => r.error);
  if (errors.length) throw new Error(errors.join("; "));
  return measureVolume(finalShape(results)!);
};

describe("extrude", () => {
  it("extrudes a rectangle", () => {
    expect(volume([rectSketch(10, 4), extrude()])).toBeCloseTo(200);
  });

  it("respects units, flip and symmetric", () => {
    const r = new Rebuilder().rebuild([rectSketch(10, 10), extrude({ distance: len(1, "in"), direction: "symmetric", flip: true })]);
    const [min, max] = finalShape(r)!.boundingBox.bounds;
    expect(min[2]).toBeCloseTo(-12.7);
    expect(max[2]).toBeCloseTo(12.7);
  });

  it("cuts with a second extrude", () => {
    const cut = rectSketch(2, 2, { kind: "std", name: "XY" }, "s2");
    expect(volume([rectSketch(10, 10), extrude(), cut, extrude({ id: "e2", sketchId: "s2", operation: "remove" })])).toBeCloseTo(480);
  });

  it("extrudes a plate with a circular hole", () => {
    const s = rectSketch(10, 10);
    s.points.push({ id: "c", x: 5, y: 5 });
    s.entities.push({ id: "C", kind: "circle", center: "c", radius: 2 });
    expect(volume([s, extrude({ distance: len(1, "mm") })])).toBeCloseTo(100 - Math.PI * 4, 3);
  });

  it("works on a face sketch frame", () => {
    const frame = faceFrame([0, 0, 5], [0, 0, 1]);
    const top = rectSketch(2, 2, { kind: "face", frame }, "s2");
    const r = new Rebuilder().rebuild([rectSketch(10, 10), extrude(), top, extrude({ id: "e2", sketchId: "s2" })]);
    expect(finalShape(r)!.boundingBox.bounds[1][2]).toBeCloseTo(10);
  });

  it("reports a missing sketch instead of crashing", () => {
    const r = new Rebuilder().rebuild([extrude()]);
    expect(r[0].error).toMatch(/sketch was deleted/);
  });

  it("updates when an upstream sketch changes and reuses cached results", () => {
    const rb = new Rebuilder();
    const s = rectSketch(10, 10);
    rb.rebuild([s, extrude()]);
    const s2 = rectSketch(20, 10);
    const r = rb.rebuild([s2, extrude()]);
    expect(measureVolume(finalShape(r)!)).toBeCloseTo(1000);
  });
});

describe("fillet and chamfer", () => {
  const base = () => [rectSketch(10, 10), extrude({ distance: len(10, "mm") })];
  const topEdge = () => {
    const shape = finalShape(new Rebuilder().rebuild(base()))!;
    const e = shape.edges.find((x) => {
      const m = x.pointAt(0.5);
      return Math.abs(m.z - 10) < 1e-6 && Math.abs(m.y) < 1e-6;
    })!;
    return edgeRefOf(e);
  };

  it("fillets a picked edge", () => {
    const f: FilletFeature = { id: "f", type: "fillet", name: "Fillet 1", edges: [topEdge()], radius: len(2, "mm") };
    expect(volume([...base(), f])).toBeCloseTo(1000 - (4 - Math.PI) * 10, 3);
  });

  it("follows the edge after the part gets taller", () => {
    const f: FilletFeature = { id: "f", type: "fillet", name: "Fillet 1", edges: [topEdge()], radius: len(2, "mm") };
    const taller = [rectSketch(10, 10), extrude({ distance: len(14, "mm") }), f];
    expect(volume(taller)).toBeCloseTo(1400 - (4 - Math.PI) * 10, 3);
  });

  it("reports a fillet that is too big", () => {
    const f: FilletFeature = { id: "f", type: "fillet", name: "Fillet 1", edges: [topEdge()], radius: len(50, "mm") };
    const r = new Rebuilder().rebuild([...base(), f]);
    expect(r[2].error).toBeTruthy();
  });

  const chamfer = (over: Partial<ChamferFeature>): ChamferFeature => ({
    id: "c", type: "chamfer", name: "Chamfer 1", edges: [topEdge()], mode: "equal",
    distance: len(2, "mm"), distance2: len(1, "mm"), angle: deg(45), flip: false, ...over,
  });

  it("chamfers with equal distances", () => {
    expect(volume([...base(), chamfer({})])).toBeCloseTo(1000 - 2 * 10, 3);
  });

  it("chamfers with two distances", () => {
    expect(volume([...base(), chamfer({ mode: "twoDistances" })])).toBeCloseTo(1000 - 1 * 10, 3);
  });

  it("chamfers with distance and angle", () => {
    expect(volume([...base(), chamfer({ mode: "distanceAngle", angle: deg(45) })])).toBeCloseTo(1000 - 2 * 10, 3);
  });
});

describe("hole", () => {
  const hole = (over: Partial<HoleFeature>): HoleFeature => ({
    id: "h", type: "hole", name: "Hole 1",
    placements: [{ point: [5, 5, 10], normal: [0, 0, 1] }],
    holeType: "simple", end: "through", diameter: len(2, "mm"), depth: len(4, "mm"), tipAngle: deg(118),
    cboreDiameter: len(4, "mm"), cboreDepth: len(2, "mm"), csinkDiameter: len(4, "mm"), csinkAngle: deg(90),
    ...over,
  });
  const base = () => [rectSketch(10, 10), extrude({ distance: len(10, "mm") })];

  it("drills a simple through hole", () => {
    expect(volume([...base(), hole({})])).toBeCloseTo(1000 - Math.PI * 10, 2);
  });

  it("drills a flat bottomed blind hole", () => {
    expect(volume([...base(), hole({ end: "blind", tipAngle: deg(180) })])).toBeCloseTo(1000 - Math.PI * 4, 2);
  });

  it("adds a drill point to blind holes", () => {
    const cone = (Math.PI * 1 * (1 / Math.tan((59 * Math.PI) / 180))) / 3;
    expect(volume([...base(), hole({ end: "blind" })])).toBeCloseTo(1000 - Math.PI * 4 - cone, 2);
  });

  it("counterbores", () => {
    expect(volume([...base(), hole({ holeType: "counterbore" })])).toBeCloseTo(1000 - Math.PI * 4 * 2 - Math.PI * 8, 2);
  });

  it("countersinks", () => {
    // 90° sink from r=2 to r=1 over depth 1: a cone frustum.
    const frustum = (Math.PI * 1 * (4 + 2 + 1)) / 3;
    expect(volume([...base(), hole({ holeType: "countersink" })])).toBeCloseTo(1000 - frustum - Math.PI * 9, 2);
  });

  it("checks its inputs", () => {
    expect(() => holeProfile(hole({ holeType: "counterbore", cboreDiameter: len(1, "mm") }), 100)).toThrow(/bigger/);
  });
});
