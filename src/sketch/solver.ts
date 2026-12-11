// Bridges SupahCAD sketches to FreeCAD's planegcs solver (WebAssembly).
import { GcsWrapper, SolveStatus, init_planegcs_module, type SketchPrimitive } from "@salusoft89/planegcs";
import type { Id, SketchConstraint, SketchEntity, SketchFeature } from "../core/model";
import { toMm, toRad } from "../core/units";
import { arcGeom, lineAngle, normAngle, pointMap, type PointMap } from "./geometry";

type Prim = SketchPrimitive;

export interface Drag {
  point: Id;
  x: number;
  y: number;
}

export interface SolveResult {
  ok: boolean;
  /** Solved sketch (points and circle radii updated). Unchanged input when the solve failed. */
  sketch: SketchFeature;
  /** Remaining degrees of freedom. 0 means fully defined. */
  dof: number;
  /** Constraint ids the solver reports as conflicting. */
  conflicting: Id[];
  redundant: Id[];
}

/** Picks the angle target on the same branch as the current geometry, so solving does not flip lines. */
function angleTarget(current: number, value: number): number {
  const options = [value, -value, Math.PI - value, value - Math.PI];
  let best = options[0];
  let bestD = Infinity;
  for (const o of options) {
    const d = Math.abs(normAngle(o - current + Math.PI) - Math.PI);
    if (d < bestD) {
      bestD = d;
      best = o;
    }
  }
  return best;
}

function entityKind(entities: Map<Id, SketchEntity>, id: Id): SketchEntity["kind"] | "point" {
  return entities.get(id)?.kind ?? "point";
}

function constraintPrims(c: SketchConstraint, ents: Map<Id, SketchEntity>, pts: PointMap): Prim[] {
  const id = c.id;
  const k = (x: Id) => entityKind(ents, x);
  switch (c.kind) {
    case "coincident":
      return [{ id, type: "p2p_coincident", p1_id: c.a, p2_id: c.b }];
    case "pointOnLine":
      return [{ id, type: "point_on_line_pl", p_id: c.point, l_id: c.line }];
    case "pointOnCurve":
      return k(c.curve) === "arc"
        ? [{ id, type: "point_on_arc", p_id: c.point, a_id: c.curve }]
        : [{ id, type: "point_on_circle", p_id: c.point, c_id: c.curve }];
    case "midpoint": {
      const l = ents.get(c.line);
      if (l?.kind !== "line") return [];
      return [{ id, type: "p2p_symmetric_ppp", p1_id: l.p1, p2_id: l.p2, p_id: c.point }];
    }
    case "horizontal":
      return [{ id, type: "horizontal_l", l_id: c.line }];
    case "vertical":
      return [{ id, type: "vertical_l", l_id: c.line }];
    case "horizontalPoints":
      return [{ id, type: "horizontal_pp", p1_id: c.a, p2_id: c.b }];
    case "verticalPoints":
      return [{ id, type: "vertical_pp", p1_id: c.a, p2_id: c.b }];
    case "parallel":
      return [{ id, type: "parallel", l1_id: c.a, l2_id: c.b }];
    case "perpendicular":
      return [{ id, type: "perpendicular_ll", l1_id: c.a, l2_id: c.b }];
    case "equal": {
      const [ka, kb] = [k(c.a), k(c.b)];
      if (ka === "line" && kb === "line") return [{ id, type: "equal_length", l1_id: c.a, l2_id: c.b }];
      if (ka === "circle" && kb === "circle") return [{ id, type: "equal_radius_cc", c1_id: c.a, c2_id: c.b }];
      if (ka === "arc" && kb === "arc") return [{ id, type: "equal_radius_aa", a1_id: c.a, a2_id: c.b }];
      if (ka === "circle" && kb === "arc") return [{ id, type: "equal_radius_ca", c1_id: c.a, a2_id: c.b }];
      if (ka === "arc" && kb === "circle") return [{ id, type: "equal_radius_ca", c1_id: c.b, a2_id: c.a }];
      return [];
    }
    case "tangent": {
      const [ka, kb] = [k(c.a), k(c.b)];
      if (ka === "line" && kb === "circle") return [{ id, type: "tangent_lc", l_id: c.a, c_id: c.b }];
      if (ka === "circle" && kb === "line") return [{ id, type: "tangent_lc", l_id: c.b, c_id: c.a }];
      if (ka === "line" && kb === "arc") return [{ id, type: "tangent_la", l_id: c.a, a_id: c.b }];
      if (ka === "arc" && kb === "line") return [{ id, type: "tangent_la", l_id: c.b, a_id: c.a }];
      if (ka === "circle" && kb === "circle") return [{ id, type: "tangent_cc", c1_id: c.a, c2_id: c.b }];
      if (ka === "arc" && kb === "arc") return [{ id, type: "tangent_aa", a1_id: c.a, a2_id: c.b }];
      if (ka === "circle" && kb === "arc") return [{ id, type: "tangent_ca", c_id: c.a, a_id: c.b }];
      if (ka === "arc" && kb === "circle") return [{ id, type: "tangent_ca", c_id: c.b, a_id: c.a }];
      return [];
    }
    case "fix":
      return []; // handled by marking the point fixed
    case "distance": {
      const d = toMm(c.value);
      if (k(c.b) === "line") return [{ id, type: "p2l_distance", p_id: c.a, l_id: c.b, distance: d }];
      if (k(c.a) === "line") return [{ id, type: "p2l_distance", p_id: c.b, l_id: c.a, distance: d }];
      return [{ id, type: "p2p_distance", p1_id: c.a, p2_id: c.b, distance: d }];
    }
    case "length": {
      const l = ents.get(c.line);
      if (l?.kind !== "line") return [];
      return [{ id, type: "p2p_distance", p1_id: l.p1, p2_id: l.p2, distance: toMm(c.value) }];
    }
    case "radius":
      return k(c.curve) === "arc"
        ? [{ id, type: "arc_radius", a_id: c.curve, radius: toMm(c.value) }]
        : [{ id, type: "circle_radius", c_id: c.curve, radius: toMm(c.value) }];
    case "diameter":
      return k(c.curve) === "arc"
        ? [{ id, type: "arc_diameter", a_id: c.curve, diameter: toMm(c.value) }]
        : [{ id, type: "circle_diameter", c_id: c.curve, diameter: toMm(c.value) }];
    case "angle": {
      const la = ents.get(c.a);
      const lb = ents.get(c.b);
      if (la?.kind !== "line" || lb?.kind !== "line") return [];
      const [a1, a2, b1, b2] = [pts.get(la.p1), pts.get(la.p2), pts.get(lb.p1), pts.get(lb.p2)];
      if (!a1 || !a2 || !b1 || !b2) return [];
      const current = lineAngle(b1, b2) - lineAngle(a1, a2);
      return [{ id, type: "l2l_angle_ll", l1_id: c.a, l2_id: c.b, angle: angleTarget(current, toRad(c.value)) }];
    }
  }
}

/** Converts a sketch to planegcs primitives. Points come first, then curves, then constraints. */
export function toPrimitives(sketch: SketchFeature, drag: Drag[] = []): Prim[] {
  const pts = pointMap(sketch);
  const ents = new Map(sketch.entities.map((e) => [e.id, e]));
  const fixed = new Set(sketch.constraints.filter((c) => c.kind === "fix").map((c) => (c as { point: Id }).point));
  const prims: Prim[] = sketch.points.map((p) => ({ id: p.id, type: "point", x: p.x, y: p.y, fixed: fixed.has(p.id) }));
  const rules: Prim[] = [];
  for (const e of sketch.entities) {
    if (e.kind === "line") prims.push({ id: e.id, type: "line", p1_id: e.p1, p2_id: e.p2 });
    else if (e.kind === "circle") prims.push({ id: e.id, type: "circle", c_id: e.center, radius: e.radius });
    else {
      const g = arcGeom(e, pts);
      if (!g) continue;
      prims.push({
        id: e.id,
        type: "arc",
        c_id: e.center,
        start_id: e.start,
        end_id: e.end,
        radius: g.r,
        start_angle: g.a0,
        end_angle: g.a0 + g.sweep,
      });
      rules.push({ id: `${e.id}#rules`, type: "arc_rules", a_id: e.id });
    }
  }
  prims.push(...rules);
  for (const c of sketch.constraints) prims.push(...constraintPrims(c, ents, pts));
  drag.forEach((d, i) => {
    prims.push({ id: `#drag-x${i}`, type: "coordinate_x", p_id: d.point, x: d.x, temporary: true });
    prims.push({ id: `#drag-y${i}`, type: "coordinate_y", p_id: d.point, y: d.y, temporary: true });
  });
  return prims;
}

export class SketchSolver {
  private constructor(private readonly gcs: GcsWrapper) {}

  /** Loads the solver. Pass the .wasm URL in the browser; Node finds it on its own. */
  static async create(wasmUrl?: string): Promise<SketchSolver> {
    const mod = await init_planegcs_module(wasmUrl ? { locateFile: () => wasmUrl } : undefined);
    return new SketchSolver(new GcsWrapper(new mod.GcsSystem()));
  }

  solve(sketch: SketchFeature, drag?: Drag | Drag[]): SolveResult {
    const g = this.gcs;
    g.clear_data();
    g.push_primitives_and_params(toPrimitives(sketch, drag === undefined ? [] : Array.isArray(drag) ? drag : [drag]));
    const status = g.solve();
    const conflicting = g.get_gcs_conflicting_constraints();
    const redundant = g.get_gcs_redundant_constraints();
    const ok = (status === SolveStatus.Success || status === SolveStatus.Converged) && conflicting.length === 0;
    const dof = g.gcs.dof();
    if (!ok) return { ok, sketch, dof, conflicting, redundant };
    g.apply_solution();
    const solved = new Map(g.sketch_index.get_primitives().map((p) => [p.id, p]));
    const next: SketchFeature = {
      ...sketch,
      points: sketch.points.map((p) => {
        const s = solved.get(p.id);
        return s && s.type === "point" ? { ...p, x: s.x, y: s.y } : p;
      }),
      entities: sketch.entities.map((e) => {
        if (e.kind !== "circle") return e;
        const s = solved.get(e.id);
        return s && s.type === "circle" ? { ...e, radius: s.radius } : e;
      }),
    };
    return { ok, sketch: next, dof, conflicting, redundant };
  }
}
