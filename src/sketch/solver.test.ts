import { beforeAll, describe, expect, it } from "vitest";
import { createSketch, newId, type NewConstraint, type SketchConstraint, type SketchFeature } from "../core/model";
import { deg, len } from "../core/units";
import { SketchSolver } from "./solver";
import { dist, pointMap } from "./geometry";

let solver: SketchSolver;
beforeAll(async () => {
  solver = await SketchSolver.create();
});

function lineSketch(): SketchFeature {
  const s = createSketch([], { kind: "std", name: "XY" });
  s.points.push({ id: "a", x: 1, y: 1 }, { id: "b", x: 20, y: 6 });
  s.entities.push({ id: "L", kind: "line", p1: "a", p2: "b" });
  return s;
}

const add = (s: SketchFeature, ...cs: NewConstraint[]) => {
  for (const c of cs) s.constraints.push({ id: newId(), ...c } as SketchConstraint);
  return s;
};

describe("SketchSolver", () => {
  it("applies horizontal and length constraints", () => {
    const s = add(lineSketch(), { kind: "horizontal", line: "L" }, { kind: "length", line: "L", value: len(1, "in") });
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    const p = pointMap(r.sketch);
    expect(p.get("a")!.y).toBeCloseTo(p.get("b")!.y);
    expect(dist(p.get("a")!, p.get("b")!)).toBeCloseTo(25.4);
  });

  it("keeps the origin fixed and reports remaining freedom", () => {
    const s = add(lineSketch(), { kind: "coincident", a: "a", b: "origin" });
    const r = solver.solve(s);
    const p = pointMap(r.sketch);
    expect(p.get("origin")).toMatchObject({ x: 0, y: 0 });
    expect(p.get("a")!.x).toBeCloseTo(0);
    expect(r.dof).toBe(2);
  });

  it("is fully defined with enough constraints", () => {
    const s = add(
      lineSketch(),
      { kind: "coincident", a: "a", b: "origin" },
      { kind: "horizontal", line: "L" },
      { kind: "length", line: "L", value: len(10, "mm") },
    );
    const r = solver.solve(s);
    expect(r.dof).toBe(0);
    expect(pointMap(r.sketch).get("b")!.x).toBeCloseTo(10);
  });

  it("solves circle diameters", () => {
    const s = createSketch([], { kind: "std", name: "XY" });
    s.points.push({ id: "c", x: 3, y: 4 });
    s.entities.push({ id: "C", kind: "circle", center: "c", radius: 7 });
    add(s, { kind: "diameter", curve: "C", value: len(2, "cm") });
    const r = solver.solve(s);
    expect(r.ok).toBe(true);
    expect((r.sketch.entities[0] as { radius: number }).radius).toBeCloseTo(10);
  });

  it("solves angles without flipping the line over", () => {
    const s = createSketch([], { kind: "std", name: "XY" });
    s.points.push({ id: "a", x: 0, y: 0 }, { id: "b", x: 10, y: 0 }, { id: "c", x: 0, y: 0 }, { id: "d", x: 10, y: 4 });
    s.entities.push({ id: "L1", kind: "line", p1: "a", p2: "b" }, { id: "L2", kind: "line", p1: "c", p2: "d" });
    add(s, { kind: "fix", point: "a" }, { kind: "fix", point: "b" }, { kind: "fix", point: "c" });
    add(s, { kind: "angle", a: "L1", b: "L2", value: deg(30) });
    const r = solver.solve(s);
    const d = pointMap(r.sketch).get("d")!;
    expect((Math.atan2(d.y, d.x) * 180) / Math.PI).toBeCloseTo(30, 3);
  });

  it("keeps arcs consistent", () => {
    const s = createSketch([], { kind: "std", name: "XY" });
    s.points.push({ id: "c", x: 0, y: 0 }, { id: "s", x: 5, y: 0 }, { id: "e", x: 0, y: 5 });
    s.entities.push({ id: "A", kind: "arc", center: "c", start: "s", end: "e" });
    add(s, { kind: "radius", curve: "A", value: len(8, "mm") });
    const r = solver.solve(s);
    const p = pointMap(r.sketch);
    expect(dist(p.get("c")!, p.get("s")!)).toBeCloseTo(8);
    expect(dist(p.get("c")!, p.get("e")!)).toBeCloseTo(8);
  });

  it("drags a point while respecting constraints", () => {
    const s = add(lineSketch(), { kind: "horizontal", line: "L" }, { kind: "fix", point: "a" });
    const r = solver.solve(s, { point: "b", x: 30, y: 50 });
    const b = pointMap(r.sketch).get("b")!;
    expect(b.x).toBeCloseTo(30, 3);
    expect(b.y).toBeCloseTo(1, 3);
  });

  it("reports conflicts", () => {
    const s = add(lineSketch(), { kind: "horizontal", line: "L" }, { kind: "vertical", line: "L" }, {
      kind: "length",
      line: "L",
      value: len(5, "mm"),
    });
    const r = solver.solve(s);
    expect(r.ok).toBe(false);
  });
});
