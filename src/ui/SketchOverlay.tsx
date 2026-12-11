// HTML drawn over the 3D view: dimension labels, constraint badges, plane names.
import { useRef } from "preact/hooks";
import type { Id, SketchConstraint, SketchFeature, StdPlane, Vec2 } from "../core/model";
import { stdPlaneFrame } from "../core/model";
import { formatAngle, formatLength, parseAngle, parseLength, type Length } from "../core/units";
import { toWorld } from "../kernel/frames";
import * as store from "../app/store";
import { moveDimensionLabel, updateDimension } from "../sketch/edit";
import { arcGeom, arcMidpoint, pointMap } from "../sketch/geometry";
import { cameraTick, viewportRef } from "../viewport/Viewport";
import { editingDimension } from "../viewport/sketchInteraction";
import { Icon, type IconName } from "./icons";

type Screen = [number, number];

function useProjector(s: SketchFeature | null) {
  void cameraTick.value;
  const vp = viewportRef.current;
  if (!vp || !s) return null;
  const frame = vp.frameOfSketch(s);
  const project = (p: Vec2): Screen => vp.project(toWorld(frame, p));
  const unproject = (x: number, y: number): Vec2 | null => vp.planePoint(frame, x, y)?.local ?? null;
  return { project, unproject };
}

function midOf(s: SketchFeature, id: Id): Vec2 | null {
  const pts = pointMap(s);
  const p = pts.get(id);
  if (p) return [p.x, p.y];
  const e = s.entities.find((x) => x.id === id);
  if (!e) return null;
  if (e.kind === "line") {
    const a = pts.get(e.p1)!;
    const b = pts.get(e.p2)!;
    return [(a.x + b.x) / 2, (a.y + b.y) / 2];
  }
  if (e.kind === "circle") {
    const c = pts.get(e.center)!;
    return [c.x + e.radius * Math.SQRT1_2, c.y + e.radius * Math.SQRT1_2];
  }
  const g = arcGeom(e, pts);
  return g ? arcMidpoint(g) : null;
}

/** Where a dimension measures from (its leader line ends here). */
function dimensionAnchor(s: SketchFeature, c: SketchConstraint): Vec2 | null {
  const pts = pointMap(s);
  switch (c.kind) {
    case "length":
      return midOf(s, c.line);
    case "distance": {
      const a = midOf(s, c.a);
      const b = midOf(s, c.b);
      return a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : null;
    }
    case "radius":
    case "diameter":
      return midOf(s, c.curve);
    case "angle": {
      const a = midOf(s, c.a);
      const b = midOf(s, c.b);
      return a && b ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : null;
    }
    default:
      void pts;
      return null;
  }
}

function dimensionText(c: SketchConstraint, decimals: number): string {
  if (c.kind === "angle") return formatAngle(c.value, Math.min(2, decimals));
  if (!("value" in c)) return "";
  const v = formatLength(c.value as Length, decimals);
  return c.kind === "diameter" ? `⌀ ${v}` : c.kind === "radius" ? `R ${v}` : v;
}

const GLYPHS: Partial<Record<SketchConstraint["kind"], IconName>> = {
  horizontal: "horizontal",
  vertical: "vertical",
  horizontalPoints: "horizontal",
  verticalPoints: "vertical",
  parallel: "parallel",
  perpendicular: "perpendicular",
  equal: "equal",
  tangent: "tangent",
  coincident: "coincident",
  pointOnLine: "coincident",
  pointOnCurve: "coincident",
  midpoint: "midpoint",
  fix: "fix",
};

function glyphTargets(c: SketchConstraint): Id[] {
  switch (c.kind) {
    case "horizontal":
    case "vertical":
      return [c.line];
    case "parallel":
    case "perpendicular":
    case "equal":
    case "tangent":
      return [c.a, c.b];
    case "horizontalPoints":
    case "verticalPoints":
    case "coincident":
      return [c.a];
    case "pointOnLine":
    case "pointOnCurve":
    case "midpoint":
    case "fix":
      return [c.point];
    default:
      return [];
  }
}

function select(id: Id, e: MouseEvent) {
  const add = e.ctrlKey || e.shiftKey;
  const has = store.selection.value.some((s) => s.kind === "sk" && s.id === id);
  store.selection.value = add
    ? has
      ? store.selection.value.filter((s) => !(s.kind === "sk" && s.id === id))
      : [...store.selection.value, { kind: "sk", id }]
    : [{ kind: "sk", id }];
}

function DimensionInput({ c, at }: { c: Extract<SketchConstraint, { value: unknown }>; at: Screen }) {
  const decimals = store.settings.value.precision;
  const initial = c.kind === "angle" ? formatAngle(c.value, Math.min(2, decimals)) : formatLength(c.value as Length, decimals);
  const apply = (text: string) => {
    const s = store.activeSketch.value;
    if (!s) return;
    const parsed = c.kind === "angle" ? parseAngle(text) : parseLength(text, store.settings.value.defaultUnit);
    if (!parsed.ok) return store.toast(parsed.error, true);
    if (c.kind !== "angle" && !((parsed.value as Length).value > 0)) return store.toast("A dimension must be more than zero", true);
    if (store.applySketchEdit(updateDimension(s, c.id, parsed.value as never))) editingDimension.value = null;
  };
  return (
    <input
      class="dim-input"
      style={{ left: at[0], top: at[1] }}
      value={initial}
      ref={(el) => {
        if (el && document.activeElement !== el) {
          el.focus();
          el.select();
        }
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") apply((e.target as HTMLInputElement).value);
        if (e.key === "Escape") editingDimension.value = null;
      }}
      onBlur={() => (editingDimension.value = null)}
    />
  );
}

export function SketchOverlay() {
  const s = store.activeSketch.value;
  const proj = useProjector(s);
  const drag = useRef<{ id: Id; moved: boolean } | null>(null);
  if (!s || !proj) return null;
  const decimals = store.settings.value.precision;
  const sel = new Set(store.selection.value.filter((x) => x.kind === "sk").map((x) => (x as { id: Id }).id));
  const dims = s.constraints.filter((c): c is Extract<SketchConstraint, { value: unknown }> => "value" in c);
  const lines: { from: Screen; to: Screen; key: string }[] = [];
  const labels = dims.map((c) => {
    const anchor = dimensionAnchor(s, c);
    if (!anchor) return null;
    const a = proj.project(anchor);
    const at: Screen = c.label ? proj.project(c.label) : [a[0], a[1] - 22];
    lines.push({ from: a, to: at, key: c.id });
    return { c, at };
  });

  // Constraint badges, stacked when several sit on the same spot.
  const stacks = new Map<string, number>();
  const glyphs: { c: SketchConstraint; at: Screen; icon: IconName; key: string }[] = [];
  for (const c of s.constraints) {
    const icon = GLYPHS[c.kind];
    if (!icon || (c.kind === "fix" && c.point === "origin")) continue;
    glyphTargets(c).forEach((target, i) => {
      const m = midOf(s, target);
      if (!m) return;
      const p = proj.project(m);
      const key = `${Math.round(p[0] / 4)},${Math.round(p[1] / 4)}`;
      const n = stacks.get(key) ?? 0;
      stacks.set(key, n + 1);
      glyphs.push({ c, at: [p[0] + 12 + n * 20, p[1] + 10], icon, key: `${c.id}-${i}` });
    });
  }

  return (
    <div class="overlay">
      <svg class="overlay-svg">
        {lines.map((l) => (
          <line key={l.key} x1={l.from[0]} y1={l.from[1]} x2={l.to[0]} y2={l.to[1]} class="dim-leader" />
        ))}
      </svg>
      {glyphs.map((g) => (
        <button
          key={g.key}
          class={`glyph ${sel.has(g.c.id) ? "selected" : ""}`}
          style={{ left: g.at[0], top: g.at[1] }}
          title={`${g.c.kind} constraint (click to select, Delete to remove)`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => select(g.c.id, e)}
        >
          <Icon name={g.icon} />
        </button>
      ))}
      {labels.map((l) =>
        !l ? null : editingDimension.value === l.c.id ? (
          <DimensionInput key={l.c.id} c={l.c} at={l.at} />
        ) : (
          <div
            key={l.c.id}
            class={`dim-label ${sel.has(l.c.id) ? "selected" : ""}`}
            style={{ left: l.at[0], top: l.at[1] }}
            title="Double-click to change. Drag to move."
            onPointerDown={(e) => {
              e.stopPropagation();
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              drag.current = { id: l.c.id, moved: false };
            }}
            onPointerMove={(e) => {
              if (!drag.current || drag.current.id !== l.c.id || !(e.buttons & 1)) return;
              const host = (e.currentTarget as HTMLElement).parentElement!.getBoundingClientRect();
              const p = proj.unproject(e.clientX - host.left, e.clientY - host.top);
              const cur = store.activeSketch.value;
              if (!p || !cur) return;
              drag.current.moved = true;
              store.applySketchEdit(moveDimensionLabel(cur, l.c.id, p), { solve: false, coalesce: `label-${l.c.id}` });
            }}
            onPointerUp={(e) => {
              const d = drag.current;
              drag.current = null;
              if (d && !d.moved) select(l.c.id, e);
            }}
            onDblClick={() => (editingDimension.value = l.c.id)}
          >
            {dimensionText(l.c, decimals)}
          </div>
        ),
      )}
    </div>
  );
}

const PLANE_NAMES: Record<StdPlane, string> = { XY: "Top", ZX: "Front", YZ: "Right" };

export function PlaneLabels() {
  void cameraTick.value;
  const vp = viewportRef.current;
  const s = store.settings.value;
  const m = store.mode.value;
  if (!vp || !(s.showPlanes || m.kind === "placeSketch")) return null;
  return (
    <div class="overlay">
      {(Object.keys(PLANE_NAMES) as StdPlane[]).map((name) => {
        const size = vp.planeLabelOffset();
        const [x, y] = vp.project(toWorld(stdPlaneFrame(name), [-size, size]));
        return (
          <div key={name} class="plane-label" style={{ left: x, top: y }}>
            {PLANE_NAMES[name]}
          </div>
        );
      })}
    </div>
  );
}
