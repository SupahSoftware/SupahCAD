import { describe, expect, it } from "vitest";
import { createSketch, type SketchFeature } from "../core/model";
import { findRegions, pickRegions, regionContains } from "./profiles";

function sketch(): SketchFeature {
  return createSketch([], { kind: "std", name: "XY" });
}

function rect(s: SketchFeature, x0: number, y0: number, x1: number, y1: number, tag: string) {
  const ids = [0, 1, 2, 3].map((i) => `${tag}p${i}`);
  s.points.push(
    { id: ids[0], x: x0, y: y0 },
    { id: ids[1], x: x1, y: y0 },
    { id: ids[2], x: x1, y: y1 },
    { id: ids[3], x: x0, y: y1 },
  );
  for (let i = 0; i < 4; i++) s.entities.push({ id: `${tag}l${i}`, kind: "line", p1: ids[i], p2: ids[(i + 1) % 4] });
}

describe("findRegions", () => {
  it("finds a rectangle", () => {
    const s = sketch();
    rect(s, 0, 0, 10, 5, "a");
    const r = findRegions(s);
    expect(r).toHaveLength(1);
    expect(r[0].area).toBeCloseTo(50);
    expect(regionContains(r[0], r[0].sample)).toBe(true);
  });

  it("works whichever way the lines were drawn", () => {
    const s = sketch();
    rect(s, 0, 0, 10, 5, "a");
    s.entities = s.entities.map((e) => (e.kind === "line" ? { ...e, p1: e.p2, p2: e.p1 } : e));
    expect(findRegions(s)[0].area).toBeCloseTo(50);
  });

  it("treats a circle inside a rectangle as a hole and as its own disk", () => {
    const s = sketch();
    rect(s, 0, 0, 10, 10, "a");
    s.points.push({ id: "c", x: 5, y: 5 });
    s.entities.push({ id: "C", kind: "circle", center: "c", radius: 2 });
    const r = findRegions(s);
    expect(r).toHaveLength(2);
    const plate = r.find((x) => x.holes.length === 1)!;
    expect(plate.area).toBeCloseTo(100 - Math.PI * 4, 1);
    expect(regionContains(plate, [5, 5])).toBe(false);
    // By default only the plate is extruded, so the circle makes a hole.
    expect(pickRegions(r, [])).toEqual([plate]);
    // Picking inside the circle selects the disk.
    expect(pickRegions(r, [[5, 5]])[0].area).toBeCloseTo(Math.PI * 4, 1);
  });

  it("splits two rectangles sharing an edge into two regions", () => {
    const s = sketch();
    s.points.push(
      { id: "p0", x: 0, y: 0 }, { id: "p1", x: 5, y: 0 }, { id: "p2", x: 10, y: 0 },
      { id: "p3", x: 10, y: 5 }, { id: "p4", x: 5, y: 5 }, { id: "p5", x: 0, y: 5 },
    );
    const L = (id: string, a: string, b: string) => s.entities.push({ id, kind: "line", p1: a, p2: b });
    L("a", "p0", "p1"); L("b", "p1", "p2"); L("c", "p2", "p3"); L("d", "p3", "p4");
    L("e", "p4", "p5"); L("f", "p5", "p0"); L("g", "p1", "p4");
    const r = findRegions(s);
    expect(r.map((x) => Math.round(x.area)).sort()).toEqual([25, 25]);
  });

  it("ignores dangling lines and construction geometry", () => {
    const s = sketch();
    rect(s, 0, 0, 4, 4, "a");
    s.points.push({ id: "x", x: 20, y: 20 });
    s.entities.push({ id: "dangle", kind: "line", p1: "ap2", p2: "x" });
    rect(s, 10, 10, 12, 12, "b");
    for (const e of s.entities) if (e.id.startsWith("b")) e.construction = true;
    const r = findRegions(s);
    expect(r).toHaveLength(1);
    expect(r[0].area).toBeCloseTo(16);
  });

  it("handles arcs (a D shape)", () => {
    const s = sketch();
    s.points.push({ id: "c", x: 0, y: 0 }, { id: "s", x: 0, y: -5 }, { id: "e", x: 0, y: 5 });
    s.entities.push({ id: "A", kind: "arc", center: "c", start: "s", end: "e" });
    s.entities.push({ id: "L", kind: "line", p1: "e", p2: "s" });
    const r = findRegions(s);
    expect(r).toHaveLength(1);
    expect(r[0].area).toBeCloseTo((Math.PI * 25) / 2, 0);
    expect(r[0].outer.segments.map((x) => x.kind).sort()).toEqual(["arc", "line"]);
  });

  it("ignores open shapes", () => {
    const s = sketch();
    s.points.push({ id: "a", x: 0, y: 0 }, { id: "b", x: 5, y: 0 }, { id: "c", x: 5, y: 5 });
    s.entities.push({ id: "1", kind: "line", p1: "a", p2: "b" }, { id: "2", kind: "line", p1: "b", p2: "c" });
    expect(findRegions(s)).toEqual([]);
  });
});
