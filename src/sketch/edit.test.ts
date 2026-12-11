import { beforeAll, describe, expect, it } from "vitest";
import { createSketch, type SketchFeature } from "../core/model";
import { toMm } from "../core/units";
import {
  addArc,
  addCircle,
  addConstraints,
  addLine,
  addPoint,
  addPolygon,
  addRectangle,
  constraintsFor,
  deleteItems,
  dimensionFor,
  hitTest,
  inferAxis,
  snap,
  toggleConstruction,
  updateDimension,
} from "./edit";
import { SketchSolver } from "./solver";
import { findRegions } from "./profiles";
import { arcGeom, dist, pointMap } from "./geometry";

let solver: SketchSolver;
beforeAll(async () => {
  solver = await SketchSolver.create();
});

const empty = (): SketchFeature => createSketch([], { kind: "std", name: "XY" });
const at = (x: number, y: number) => ({ p: [x, y] as [number, number] });

describe("drawing", () => {
  it("adds a line and infers horizontal", () => {
    const r = addLine(empty(), at(0, 0), at(10, 0.1));
    expect(r.sketch.entities).toHaveLength(1);
    expect(r.sketch.constraints.some((c) => c.kind === "horizontal")).toBe(true);
    expect(inferAxis([0, 0], [0.1, 10])).toBe("vertical");
    expect(inferAxis([0, 0], [10, 10])).toBeNull();
  });

  it("chains lines through a shared point and snaps to the origin", () => {
    let s = empty();
    const first = addLine(s, { p: [0, 0], target: { kind: "point", id: "origin" } }, at(10, 5));
    s = first.sketch;
    const second = addLine(s, { p: [10, 5], target: { kind: "point", id: first.endPoint! } }, at(3, 12));
    s = second.sketch;
    expect(s.entities).toHaveLength(2);
    const [l1, l2] = s.entities as { p1: string; p2: string }[];
    expect(l1.p1).toBe("origin");
    expect(l2.p1).toBe(l1.p2);
  });

  it("puts points snapped onto a curve on that curve", () => {
    const base = addLine(empty(), at(0, 0), at(10, 10)).sketch;
    const lineId = base.entities[0].id;
    const r = addLine(base, { p: [5, 5], target: { kind: "entity", id: lineId } }, at(5, -5));
    expect(r.sketch.constraints.some((c) => c.kind === "pointOnLine")).toBe(true);
  });

  it("draws a corner rectangle that stays rectangular when solved", () => {
    const { sketch } = addRectangle(empty(), at(0, 0), at(10, 5), "corner");
    expect(sketch.entities).toHaveLength(4);
    const solved = solver.solve(sketch).sketch;
    expect(findRegions(solved)[0].area).toBeCloseTo(50);
  });

  it("draws a center rectangle around its center", () => {
    const { sketch } = addRectangle(empty(), { p: [0, 0], target: { kind: "point", id: "origin" } }, at(4, 3), "center");
    const solved = solver.solve(sketch);
    expect(solved.ok).toBe(true);
    const r = findRegions(solved.sketch)[0];
    expect(r.area).toBeCloseTo(48);
    // Only width and height remain free: center is pinned to the origin.
    expect(solved.dof).toBe(2);
  });

  it("draws circles from the center or across a diameter", () => {
    const a = addCircle(empty(), at(1, 1), at(4, 5), "center").sketch;
    expect((a.entities[0] as { radius: number }).radius).toBeCloseTo(5);
    const b = addCircle(empty(), at(0, 0), at(10, 0), "corner").sketch;
    const c = b.entities[0] as { radius: number; center: string };
    expect(c.radius).toBeCloseTo(5);
    expect(pointMap(b).get(c.center)).toMatchObject({ x: 5, y: 0 });
  });

  it("draws center arcs counter-clockwise with the end on the circle", () => {
    const { sketch } = addArc(empty(), [at(0, 0), at(5, 0), at(0, 20)], "center");
    const arc = sketch.entities[0];
    const g = arcGeom(arc as never, pointMap(sketch))!;
    expect(g.r).toBeCloseTo(5);
    expect(g.sweep).toBeCloseTo(Math.PI / 2);
  });

  it("draws three point arcs through the middle point either way round", () => {
    const up = addArc(empty(), [at(-5, 0), at(5, 0), at(0, 5)], "corner").sketch;
    const down = addArc(empty(), [at(-5, 0), at(5, 0), at(0, -5)], "corner").sketch;
    for (const s of [up, down]) {
      const g = arcGeom(s.entities[0] as never, pointMap(s))!;
      expect(g.r).toBeCloseTo(5);
      expect(g.sweep).toBeCloseTo(Math.PI);
    }
    const midUp = arcGeom(up.entities[0] as never, pointMap(up))!;
    expect(Math.sin(midUp.a0 + midUp.sweep / 2)).toBeCloseTo(1);
  });

  it("draws regular polygons that stay regular", () => {
    const { sketch } = addPolygon(empty(), at(0, 0), at(10, 0), 6, "center");
    expect(sketch.entities.filter((e) => e.kind === "line")).toHaveLength(6);
    const solved = solver.solve(sketch);
    expect(solved.ok).toBe(true);
    const area = findRegions(solved.sketch)[0].area;
    expect(area).toBeCloseTo((3 * Math.sqrt(3) * 100) / 2, 1);
  });

  it("fits corner mode polygons in the box", () => {
    const { sketch } = addPolygon(empty(), at(0, 0), at(10, 10), 3, "corner");
    const ys = sketch.points.filter((p) => p.id !== "origin").map((p) => p.y);
    expect(Math.max(...ys)).toBeCloseTo(10);
  });

  it("adds a standalone point", () => {
    expect(addPoint(empty(), at(3, 3)).sketch.points).toHaveLength(2);
  });
});

describe("snapping", () => {
  it("prefers points over curves", () => {
    const s = addLine(empty(), at(0, 0), at(10, 0)).sketch;
    const end = s.entities[0] as { p2: string };
    expect(snap(s, [9.9, 0.2], 0.5).target).toEqual({ kind: "point", id: end.p2 });
    const mid = snap(s, [5, 0.3], 0.5);
    expect(mid.target?.kind).toBe("entity");
    expect(mid.p).toEqual([5, 0]);
    expect(snap(s, [5, 5], 0.5).target).toBeUndefined();
  });

  it("hit tests circles by their outline", () => {
    const s = addCircle(empty(), at(0, 0), at(5, 0), "center").sketch;
    expect(hitTest(s, [0, 5.1], 0.3)?.kind).toBe("entity");
    expect(hitTest(s, [0, 2], 0.3)).toBeNull();
  });
});

describe("constraints from selection", () => {
  const twoLines = () => {
    let s = addLine(empty(), at(0, 0), at(10, 3)).sketch;
    s = addLine(s, at(0, 5), at(8, 9)).sketch;
    return s;
  };

  it("makes lines parallel and solves", () => {
    const s = twoLines();
    const cs = constraintsFor("parallel", s, s.entities.map((e) => e.id));
    expect(Array.isArray(cs)).toBe(true);
    const solved = solver.solve(addConstraints(s, cs as never)).sketch;
    const p = pointMap(solved);
    const [a, b] = solved.entities as { p1: string; p2: string }[];
    const ang = (l: { p1: string; p2: string }) => Math.atan2(p.get(l.p2)!.y - p.get(l.p1)!.y, p.get(l.p2)!.x - p.get(l.p1)!.x);
    expect(Math.sin(ang(a) - ang(b))).toBeCloseTo(0);
  });

  it("explains what to select when the selection does not fit", () => {
    const s = twoLines();
    expect(constraintsFor("perpendicular", s, [s.entities[0].id])).toBe("Select two lines");
    expect(typeof constraintsFor("coincident", s, [])).toBe("string");
  });

  it("chooses the right coincident flavor", () => {
    const s = twoLines();
    const l = s.entities[0] as { id: string; p1: string };
    const other = s.entities[1] as { p1: string };
    expect(constraintsFor("coincident", s, [l.p1, other.p1])).toEqual([{ kind: "coincident", a: l.p1, b: other.p1 }]);
    expect(constraintsFor("coincident", s, [other.p1, l.id])).toEqual([{ kind: "pointOnLine", point: other.p1, line: l.id }]);
  });

  it("fixes the end points of a line", () => {
    const s = twoLines();
    const cs = constraintsFor("fix", s, [s.entities[0].id]);
    expect(Array.isArray(cs) && cs.length).toBe(2);
  });
});

describe("dimensions", () => {
  it("measures a line in the default unit and drives it", () => {
    const s = addLine(empty(), at(0, 0), at(25.4, 0)).sketch;
    const dim = dimensionFor(s, [s.entities[0].id], [0, 5], "in")!;
    expect(dim.kind).toBe("length");
    expect("value" in dim && dim.value).toEqual({ value: 1, unit: "in" });
    let next = addConstraints(s, [dim]);
    const id = next.constraints[next.constraints.length - 1].id;
    next = updateDimension(next, id, { value: 2, unit: "in" });
    const solved = solver.solve(next).sketch;
    const [a, b] = [...pointMap(solved).values()].filter((p) => p.id !== "origin");
    expect(dist(a, b)).toBeCloseTo(50.8);
  });

  it("gives circles a diameter and arcs a radius", () => {
    const c = addCircle(empty(), at(0, 0), at(5, 0), "center").sketch;
    const d = dimensionFor(c, [c.entities[0].id], [0, 0], "mm")!;
    expect(d.kind).toBe("diameter");
    expect("value" in d && toMm(d.value as never)).toBeCloseTo(10);
  });

  it("measures angles between lines", () => {
    let s = addLine(empty(), at(0, 0), at(10, 0)).sketch;
    s = addLine(s, at(0, 0), at(10, 10)).sketch;
    const d = dimensionFor(s, s.entities.map((e) => e.id), [3, 1], "mm")!;
    expect(d.kind).toBe("angle");
    expect("value" in d && d.value.value).toBeCloseTo(45);
  });
});

describe("deleteItems", () => {
  it("removes a line with its points and constraints", () => {
    const s = addLine(empty(), at(0, 0), at(10, 0)).sketch;
    const out = deleteItems(s, [s.entities[0].id]);
    expect(out.entities).toEqual([]);
    expect(out.points.map((p) => p.id)).toEqual(["origin"]);
    expect(out.constraints.every((c) => c.kind === "fix")).toBe(true);
  });

  it("keeps points other lines still use", () => {
    let s = addLine(empty(), at(0, 0), at(10, 0));
    const chain = addLine(s.sketch, { p: [10, 0], target: { kind: "point", id: s.endPoint! } }, at(10, 10));
    const out = deleteItems(chain.sketch, [s.sketch.entities[0].id]);
    expect(out.entities).toHaveLength(1);
    expect(out.points).toHaveLength(3);
  });

  it("cleans up polygon and center rectangle helpers", () => {
    const poly = addPolygon(empty(), at(0, 0), at(5, 0), 5, "center").sketch;
    const lines = poly.entities.filter((e) => e.kind === "line").map((e) => e.id);
    const out = deleteItems(poly, lines);
    expect(out.entities).toEqual([]);
    expect(out.points.map((p) => p.id)).toEqual(["origin"]);

    const rect = addRectangle(empty(), at(0, 0), at(4, 3), "center").sketch;
    const rl = rect.entities.filter((e) => !e.construction).map((e) => e.id);
    const after = deleteItems(rect, rl);
    expect(after.entities).toEqual([]);
    expect(after.points.map((p) => p.id)).toEqual(["origin"]);
  });

  it("never deletes the origin", () => {
    expect(deleteItems(empty(), ["origin"]).points.map((p) => p.id)).toEqual(["origin"]);
  });

  it("deleting a dimension keeps the geometry", () => {
    const s = addLine(empty(), at(0, 0), at(10, 0)).sketch;
    const dim = addConstraints(s, [dimensionFor(s, [s.entities[0].id], [0, 0], "mm")!]);
    const id = dim.constraints[dim.constraints.length - 1].id;
    const out = deleteItems(dim, [id]);
    expect(out.entities).toHaveLength(1);
    expect(out.points).toHaveLength(3);
  });
});

describe("construction", () => {
  it("toggles construction and construction curves do not make regions", () => {
    const s = addRectangle(empty(), at(0, 0), at(5, 5), "corner").sketch;
    const ids = s.entities.map((e) => e.id);
    const c = toggleConstruction(s, ids);
    expect(c.entities.every((e) => e.construction)).toBe(true);
    expect(findRegions(c)).toEqual([]);
    expect(toggleConstruction(c, ids).entities.every((e) => !e.construction)).toBe(true);
  });
});
