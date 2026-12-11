import type { SolidFeature } from "../core/model";
import * as store from "../app/store";
import { AngleField, Button, IconButton, LengthField, Segmented } from "./common";
import { Icon } from "./icons";

function Picked(props: { count: number; noun: string; hint: string; onClear: () => void }) {
  return (
    <div class="picked">
      <div>
        <div class="picked-count">{props.count ? `${props.count} ${props.noun}${props.count === 1 ? "" : "s"}` : `No ${props.noun}s yet`}</div>
        <div class="muted small">{props.hint}</div>
      </div>
      {props.count > 0 && <IconButton small icon="close" title="Clear" onClick={props.onClear} />}
    </div>
  );
}

export function FeatureDialog() {
  const m = store.mode.value;
  if (m.kind !== "feature") return null;
  const f = m.draft;
  const set = (patch: Partial<SolidFeature>) => store.updateDraft({ ...f, ...patch } as SolidFeature);
  const error = store.resultFor(f.id)?.error;
  const sketches = store.doc.value?.features.filter((x) => x.type === "sketch") ?? [];

  return (
    <div class="floating feature-dialog" onKeyDown={(e) => e.key === "Enter" && store.confirmDraft()}>
      <div class="feature-dialog-head">
        <Icon name={f.type} />
        <span class="feature-dialog-title">{f.name}</span>
        <IconButton small icon="close" title="Cancel (Esc)" onClick={() => store.cancelDraft()} />
        <IconButton small filled icon="check" title="Apply (Enter)" onClick={() => store.confirmDraft()} />
      </div>
      <div class="feature-dialog-body">
        {f.type === "extrude" && (
          <>
            <div class="field">
              <label>Sketch</label>
              <select value={f.sketchId} onChange={(e) => set({ sketchId: (e.target as HTMLSelectElement).value, regions: [] })}>
                {!f.sketchId && <option value="">Pick a sketch</option>}
                {sketches.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <Picked
              count={f.regions.length}
              noun="region"
              hint={f.regions.length ? "Click regions to add or remove them" : "All closed shapes. Click regions to choose."}
              onClear={() => set({ regions: [] })}
            />
            <LengthField label="Distance" value={f.distance} onChange={(distance) => set({ distance })} autoFocus />
            <Segmented
              value={f.direction}
              options={[
                { value: "oneSide", label: "One side" },
                { value: "symmetric", label: "Symmetric" },
              ]}
              onChange={(direction) => set({ direction })}
            />
            <Button variant="outlined" small icon="flip" onClick={() => set({ flip: !f.flip })}>
              Flip direction
            </Button>
            <Segmented
              value={f.operation}
              options={[
                { value: "add", label: "Add" },
                { value: "remove", label: "Remove" },
                { value: "intersect", label: "Intersect" },
              ]}
              onChange={(operation) => set({ operation })}
            />
          </>
        )}

        {f.type === "fillet" && (
          <>
            <Picked count={f.edges.length} noun="edge" hint="Click edges to add or remove them" onClear={() => set({ edges: [] })} />
            <LengthField label="Radius" value={f.radius} onChange={(radius) => set({ radius })} autoFocus />
          </>
        )}

        {f.type === "chamfer" && (
          <>
            <Picked count={f.edges.length} noun="edge" hint="Click edges to add or remove them" onClear={() => set({ edges: [] })} />
            <div class="field">
              <label>Type</label>
              <select value={f.mode} onChange={(e) => set({ mode: (e.target as HTMLSelectElement).value as typeof f.mode })}>
                <option value="equal">Equal distance</option>
                <option value="twoDistances">Two distances</option>
                <option value="distanceAngle">Distance and angle</option>
              </select>
            </div>
            <LengthField label={f.mode === "equal" ? "Distance" : "First distance"} value={f.distance} onChange={(distance) => set({ distance })} autoFocus />
            {f.mode === "twoDistances" && <LengthField label="Second distance" value={f.distance2} onChange={(distance2) => set({ distance2 })} />}
            {f.mode === "distanceAngle" && <AngleField label="Angle" value={f.angle} onChange={(angle) => set({ angle })} />}
            {f.mode !== "equal" && (
              <Button variant="outlined" small icon="flip" onClick={() => set({ flip: !f.flip })}>
                Flip sides
              </Button>
            )}
          </>
        )}

        {f.type === "hole" && (
          <>
            <Picked
              count={f.placements.length}
              noun="location"
              hint="Click flat faces, or sketch points for exact spots"
              onClear={() => set({ placements: [] })}
            />
            <Segmented
              value={f.holeType}
              options={[
                { value: "simple", label: "Simple" },
                { value: "counterbore", label: "C'bore" },
                { value: "countersink", label: "C'sink" },
              ]}
              onChange={(holeType) => set({ holeType })}
            />
            <LengthField label="Diameter" value={f.diameter} onChange={(diameter) => set({ diameter })} autoFocus />
            <Segmented
              value={f.end}
              options={[
                { value: "through", label: "Through all" },
                { value: "blind", label: "Blind" },
              ]}
              onChange={(end) => set({ end })}
            />
            {f.end === "blind" && (
              <>
                <LengthField label="Depth" value={f.depth} onChange={(depth) => set({ depth })} />
                <AngleField label="Tip angle (180° = flat)" value={f.tipAngle} onChange={(tipAngle) => set({ tipAngle })} />
              </>
            )}
            {f.holeType === "counterbore" && (
              <>
                <LengthField label="Counterbore diameter" value={f.cboreDiameter} onChange={(cboreDiameter) => set({ cboreDiameter })} />
                <LengthField label="Counterbore depth" value={f.cboreDepth} onChange={(cboreDepth) => set({ cboreDepth })} />
              </>
            )}
            {f.holeType === "countersink" && (
              <>
                <LengthField label="Countersink diameter" value={f.csinkDiameter} onChange={(csinkDiameter) => set({ csinkDiameter })} />
                <AngleField label="Countersink angle" value={f.csinkAngle} onChange={(csinkAngle) => set({ csinkAngle })} />
              </>
            )}
          </>
        )}
        {error && (
          <div class="feature-error">
            <Icon name="warning" />
            <span>{error}</span>
          </div>
        )}
      </div>
    </div>
  );
}
