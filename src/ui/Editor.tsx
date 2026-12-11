import { useEffect, useRef, useState } from "preact/hooks";
import { ACTION_BY_ID, actionForChord, chordFromEvent, type ActionId } from "../core/hotkeys";
import { STD_PLANE_LABELS, type Feature, type StdPlane } from "../core/model";
import { LENGTH_UNIT_LABELS } from "../core/units";
import { runAction } from "../app/actions";
import * as store from "../app/store";
import { CONSTRAINT_LABELS, constraintsFor, addConstraints, type ConstraintTool } from "../sketch/edit";
import { isTyping, Viewport, viewportRef } from "../viewport/Viewport";
import { selectedIds } from "../viewport/sketchInteraction";
import { Button, IconButton, Menu, NumberField, Segmented } from "./common";
import { FeatureDialog } from "./FeatureDialog";
import { Icon, type IconName } from "./icons";
import { SketchOverlay, PlaneLabels } from "./SketchOverlay";

const shortcut = (id: ActionId) => store.settings.value.keymap[id];

function entry(id: ActionId, icon?: IconName, opts: { disabled?: boolean; label?: string } = {}): store.MenuEntry {
  return { label: opts.label ?? ACTION_BY_ID[id].label, icon, shortcut: shortcut(id), disabled: opts.disabled, run: () => runAction(id) };
}

const MENUS: Record<string, () => store.MenuEntry[]> = {
  File: () => [
    entry("file.new", "add"),
    entry("file.open", "folder", { label: "Open…" }),
    { divider: true },
    entry("file.save", "save"),
    entry("file.saveAs", undefined, { label: "Save as…" }),
    entry("file.export", "download", { label: "Export STL / OBJ…", disabled: !store.partMesh.value }),
    { divider: true },
    entry("app.settings", "settings", { label: "Settings…" }),
    entry("file.close", "home", { label: "Close to lobby" }),
  ],
  Edit: () => [
    entry("edit.undo", "undo", { disabled: !store.canUndo.value }),
    entry("edit.redo", "redo", { disabled: !store.canRedo.value }),
    { divider: true },
    entry("edit.rename", "rename", { label: "Rename…" }),
    entry("edit.delete", "trash"),
  ],
  View: () => [
    entry("view.iso", "home"),
    entry("view.fit", "fit"),
    entry("view.normal", "sketch", { disabled: !store.isSketching.value }),
    { divider: true },
    entry("view.front"),
    entry("view.back"),
    entry("view.top"),
    entry("view.bottom"),
    entry("view.right"),
    entry("view.left"),
    { divider: true },
    {
      label: store.settings.value.showPlanes ? "Hide planes" : "Show planes",
      icon: "plane",
      run: () => void store.updateSettings({ showPlanes: !store.settings.value.showPlanes }),
    },
    {
      label: store.settings.value.showOrigin ? "Hide origin" : "Show origin",
      icon: "origin",
      run: () => void store.updateSettings({ showOrigin: !store.settings.value.showOrigin }),
    },
    {
      label: store.settings.value.theme === "dark" ? "Light theme" : "Dark theme",
      icon: "eye",
      run: () => void store.updateSettings({ theme: store.settings.value.theme === "dark" ? "light" : "dark" }),
    },
  ],
  Help: () => [
    { label: "Mouse and keyboard", icon: "keyboard", run: () => store.toast("Left: select · Right: menu · Middle drag: rotate · Wheel: zoom · Space + drag: pan") },
    { label: "About SupahCAD and licenses", icon: "info", run: () => (store.dialog.value = { kind: "about" }) },
  ],
};

function MenuBar() {
  const [open, setOpen] = useState<{ name: string; x: number; y: number } | null>(null);
  const d = store.doc.value;
  const [editingName, setEditingName] = useState(false);
  return (
    <header class="topbar">
      <img src="/icon.png" class="topbar-logo" alt="" />
      <nav class="menubar">
        {Object.keys(MENUS).map((name) => (
          <button
            key={name}
            class={`menubar-item ${open?.name === name ? "open" : ""}`}
            onClick={(e) => {
              const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
              setOpen(open?.name === name ? null : { name, x: r.left, y: r.bottom + 2 });
            }}
            onPointerEnter={(e) => {
              if (open && open.name !== name) {
                const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                setOpen({ name, x: r.left, y: r.bottom + 2 });
              }
            }}
          >
            {name}
          </button>
        ))}
      </nav>
      {open && <Menu key={open.name} x={open.x} y={open.y} items={MENUS[open.name]()} onClose={() => setOpen(null)} />}
      <div class="doc-title">
        {editingName && d ? (
          <input
            class="doc-name-input"
            value={d.name}
            ref={(el) => {
              if (el && document.activeElement !== el) {
                el.focus();
                el.select();
              }
            }}
            onBlur={(e) => {
              store.renameDocument((e.target as HTMLInputElement).value);
              setEditingName(false);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setEditingName(false);
            }}
          />
        ) : (
          <button class="doc-name" title={store.filePath.value ? "Saved part. Use Save as to rename the file." : "Click to rename"} onClick={() => !store.filePath.value && setEditingName(true)}>
            {d?.name}
          </button>
        )}
        {store.filePath.value ? (
          <span class="chip ok" title={store.filePath.value}>Saved · autosaving</span>
        ) : (
          <span class="chip warn" title="Kept safe in SupahCAD's autosave folder until you save it">Not saved yet · autosaving</span>
        )}
      </div>
      <div class="spacer" />
      <IconButton icon="undo" title={`Undo (${shortcut("edit.undo") ?? "no shortcut"})`} small disabled={!store.canUndo.value} onClick={() => store.undo()} />
      <IconButton icon="redo" title={`Redo (${shortcut("edit.redo") ?? "no shortcut"})`} small disabled={!store.canRedo.value} onClick={() => store.redo()} />
      <IconButton icon="settings" title="Settings" small onClick={() => runAction("app.settings")} />
    </header>
  );
}

function ToolButton(props: { icon: IconName; label: string; action?: ActionId; active?: boolean; disabled?: boolean; onClick?: () => void }) {
  const key = props.action ? shortcut(props.action) : null;
  return (
    <button
      class={`tool ${props.active ? "active" : ""}`}
      disabled={props.disabled}
      title={key ? `${props.label} (${key})` : props.label}
      onClick={props.onClick ?? (() => props.action && runAction(props.action))}
    >
      <Icon name={props.icon} />
      <span>{props.label}</span>
    </button>
  );
}

const CONSTRAINT_ICONS: Record<ConstraintTool, IconName> = {
  coincident: "coincident",
  horizontal: "horizontal",
  vertical: "vertical",
  parallel: "parallel",
  perpendicular: "perpendicular",
  equal: "equal",
  tangent: "tangent",
  midpoint: "midpoint",
  fix: "fix",
};

function applyConstraintTool(tool: ConstraintTool) {
  const s = store.activeSketch.value;
  if (!s) return;
  const cs = constraintsFor(tool, s, selectedIds());
  if (typeof cs === "string") return store.toast(cs);
  if (store.applySketchEdit(addConstraints(s, cs))) store.selection.value = [];
}

function Toolbar() {
  const m = store.mode.value;
  const sketching = m.kind === "sketch";
  const tool = sketching ? m.tool : null;
  const feature = m.kind === "feature" ? m.draft.type : null;
  return (
    <div class="toolbar" role="toolbar">
      <div class="tool-group">
        <div class="tool-group-label">2D</div>
        <div class="tool-row">
          <ToolButton icon="sketch" label="Sketch" action="tool.sketch" active={m.kind === "placeSketch"} />
          <div class="tool-sep" />
          <ToolButton icon="line" label="Line" action="tool.line" active={tool === "line"} disabled={!sketching} />
          <ToolButton icon="rectangle" label="Rectangle" action="tool.rectangle" active={tool === "rectangle"} disabled={!sketching} />
          <ToolButton icon="circle" label="Circle" action="tool.circle" active={tool === "circle"} disabled={!sketching} />
          <ToolButton icon="arc" label="Arc" action="tool.arc" active={tool === "arc"} disabled={!sketching} />
          <ToolButton icon="polygon" label="Polygon" action="tool.polygon" active={tool === "polygon"} disabled={!sketching} />
          <ToolButton icon="point" label="Point" active={tool === "point"} disabled={!sketching} onClick={() => store.setSketchTool("point")} />
          <ToolButton icon="dimension" label="Dimension" action="tool.dimension" active={tool === "dimension"} disabled={!sketching} />
          <ToolButton icon="construction" label="Construction" action="tool.construction" active={sketching && m.construction} disabled={!sketching} />
          <div class="tool-sep" />
          <div class="constraint-grid">
            {(Object.keys(CONSTRAINT_ICONS) as ConstraintTool[]).map((c) => (
              <IconButton key={c} small icon={CONSTRAINT_ICONS[c]} title={`${CONSTRAINT_LABELS[c]} constraint`} disabled={!sketching} onClick={() => applyConstraintTool(c)} />
            ))}
          </div>
        </div>
      </div>
      <div class="tool-group">
        <div class="tool-group-label">3D</div>
        <div class="tool-row">
          <ToolButton icon="extrude" label="Extrude" action="tool.extrude" active={feature === "extrude"} />
          <ToolButton icon="fillet" label="Fillet" action="tool.fillet" active={feature === "fillet"} />
          <ToolButton icon="chamfer" label="Chamfer" action="tool.chamfer" active={feature === "chamfer"} />
          <ToolButton icon="hole" label="Hole" action="tool.hole" active={feature === "hole"} />
        </div>
      </div>
    </div>
  );
}

const FEATURE_ICONS: Record<Feature["type"], IconName> = {
  sketch: "sketch",
  extrude: "extrude",
  fillet: "fillet",
  chamfer: "chamfer",
  hole: "hole",
};

function FeatureRow({ f }: { f: Feature }) {
  const sel = store.selection.value.some((s) => s.kind === "feature" && s.id === f.id);
  const m = store.mode.value;
  const editing = (m.kind === "sketch" && m.sketchId === f.id) || (m.kind === "feature" && m.editingId === f.id);
  const error = store.resultFor(f.id)?.error;
  const renaming = store.renamingId.value === f.id;
  const menu = (e: MouseEvent) => {
    e.preventDefault();
    store.selection.value = [{ kind: "feature", id: f.id }];
    store.contextMenu.value = {
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: f.type === "sketch" ? "Edit sketch" : "Edit", icon: "edit", run: () => store.editFeature(f.id) },
        { label: "Rename", icon: "rename", shortcut: shortcut("edit.rename"), run: () => (store.renamingId.value = f.id) },
        { label: f.suppressed ? "Unsuppress" : "Suppress", icon: f.suppressed ? "eye" : "eyeOff", run: () => store.toggleSuppress(f.id) },
        ...(f.type === "sketch" ? [{ label: "Extrude", icon: "extrude", run: () => store.startFeatureTool("extrude") }] : []),
        { divider: true },
        { label: "Delete", icon: "trash", danger: true, shortcut: shortcut("edit.delete"), run: () => store.deleteFeatures([f.id]) },
      ],
    };
  };
  return (
    <div
      class={`tree-row ${sel ? "selected" : ""} ${editing ? "editing" : ""} ${f.suppressed ? "suppressed" : ""} ${error ? "has-error" : ""}`}
      title={error ? `${f.name}: ${error}` : f.name}
      onClick={(e) => {
        const add = e.ctrlKey || e.shiftKey;
        const item: store.SelItem = { kind: "feature", id: f.id };
        store.selection.value = add
          ? sel
            ? store.selection.value.filter((s) => !(s.kind === "feature" && s.id === f.id))
            : [...store.selection.value, item]
          : [item];
      }}
      onDblClick={() => store.editFeature(f.id)}
      onContextMenu={menu}
    >
      <Icon name={error ? "warning" : FEATURE_ICONS[f.type]} class="tree-icon" />
      {renaming ? (
        <input
          class="tree-rename"
          value={f.name}
          ref={(el) => {
            if (el && document.activeElement !== el) {
              el.focus();
              el.select();
            }
          }}
          onBlur={(e) => {
            store.renameFeature(f.id, (e.target as HTMLInputElement).value);
            store.renamingId.value = null;
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") store.renamingId.value = null;
          }}
          onClick={(e) => e.stopPropagation()}
          onDblClick={(e) => e.stopPropagation()}
        />
      ) : (
        <span class="tree-label">{f.name}</span>
      )}
    </div>
  );
}

function Hierarchy() {
  const d = store.doc.value;
  const m = store.mode.value;
  const draft = m.kind === "feature" && !m.editingId ? m.draft : null;
  return (
    <aside class="panel hierarchy">
      <div class="panel-title">Features</div>
      <div class="tree">
        <div class="tree-section">Origin</div>
        {(["XY", "ZX", "YZ"] as StdPlane[]).map((name) => {
          const sel = store.selection.value.some((s) => s.kind === "plane" && s.name === name);
          return (
            <div
              key={name}
              class={`tree-row plane ${sel ? "selected" : ""}`}
              onClick={() => (store.selection.value = [{ kind: "plane", name }])}
              onDblClick={() => store.createSketchOn({ kind: "std", name })}
              title="Double-click to start a sketch on this plane"
            >
              <Icon name="plane" class="tree-icon" />
              <span class="tree-label">{STD_PLANE_LABELS[name]}</span>
            </div>
          );
        })}
        <div class="tree-section">Part</div>
        {d?.features.length === 0 && !draft && <div class="tree-empty">Start with Sketch, then pick a plane.</div>}
        {d?.features.map((f) => <FeatureRow key={f.id} f={f} />)}
        {draft && (
          <div class="tree-row editing draft">
            <Icon name={FEATURE_ICONS[draft.type]} class="tree-icon" />
            <span class="tree-label">{draft.name}</span>
          </div>
        )}
      </div>
    </aside>
  );
}

function SketchBar() {
  const m = store.mode.value;
  const s = store.activeSketch.value;
  if (m.kind !== "sketch" || !s) return null;
  const dof = store.sketchDof.value;
  const shapeTool = m.tool === "rectangle" || m.tool === "circle" || m.tool === "polygon" || m.tool === "arc";
  const modeLabels: Record<string, [string, string]> = {
    rectangle: ["Corner to corner", "Center"],
    circle: ["Corner to corner", "Center"],
    polygon: ["Corner to corner", "Center"],
    arc: ["3 point", "Center"],
  };
  return (
    <div class="floating sketch-bar">
      <div class="sketch-bar-main">
        <Icon name="sketch" />
        <span class="sketch-name">{s.name}</span>
        <span class={`chip ${dof === 0 ? "ok" : ""}`}>
          {dof === null ? "" : dof === 0 ? "Fully defined" : `${dof} degree${dof === 1 ? "" : "s"} of freedom left`}
        </span>
        <Button variant="filled" icon="check" small onClick={() => store.finishSketch()} title={`Finish sketch (${shortcut("sketch.done") ?? "no shortcut"})`}>
          Done
        </Button>
      </div>
      {shapeTool && (
        <div class="sketch-bar-options">
          <div style={{ width: 280 }}>
            <Segmented
              value={m.shapeMode}
              options={[
                { value: "corner", label: modeLabels[m.tool][0] },
                { value: "center", label: modeLabels[m.tool][1] },
              ]}
              onChange={(v) => store.setSketchOptions({ shapeMode: v })}
            />
          </div>
          {m.tool === "polygon" && (
            <div style={{ width: 90 }}>
              <NumberField label="Sides" value={m.polygonSides} min={3} max={64} onChange={(n) => store.setSketchOptions({ polygonSides: n })} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PlaceSketchBar() {
  if (store.mode.value.kind !== "placeSketch") return null;
  return (
    <div class="floating sketch-bar">
      <div class="sketch-bar-main">
        <Icon name="sketch" />
        <span>Click a plane or a flat face to sketch on</span>
        <Button small onClick={() => (store.mode.value = { kind: "idle" })}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function ViewportHost() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const vp = new Viewport(ref.current!);
    viewportRef.current = vp;
    store.viewportHooks.setCamera?.(store.doc.value?.camera);
    return () => {
      vp.dispose();
      viewportRef.current = null;
    };
  }, []);
  return (
    <div class="viewport-wrap">
      <div class="viewport" ref={ref} />
      <PlaneLabels />
      <SketchOverlay />
      <SketchBar />
      <PlaceSketchBar />
      <FeatureDialog />
      <div class="view-buttons">
        <IconButton icon="home" small title={`Isometric (${shortcut("view.iso") ?? "no shortcut"})`} onClick={() => runAction("view.iso")} />
        <IconButton icon="fit" small title={`Zoom to fit (${shortcut("view.fit") ?? "no shortcut"})`} onClick={() => runAction("view.fit")} />
      </div>
    </div>
  );
}

function StatusBar() {
  const s = store.settings.value;
  const m = store.mode.value;
  let text = store.hint.value;
  if (m.kind === "idle") text = "Middle drag to rotate · Wheel to zoom · Hold Space and drag to pan · Right click for options";
  if (m.kind === "placeSketch") text = "Click a plane or a flat face. Esc to cancel.";
  if (m.kind === "feature") text = "Pick in the view, set options, then press the check mark. Esc to cancel.";
  return (
    <footer class="statusbar">
      <span class="status-hint">{text}</span>
      <span class="spacer" />
      <span class="muted">Units: {LENGTH_UNIT_LABELS[s.defaultUnit]}</span>
      <span class="muted">Precision: {(0.1 ** s.precision).toFixed(s.precision)}</span>
    </footer>
  );
}

/** Global shortcuts while the editor is open. */
function useHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e) || store.dialog.value) return;
      if (e.key === "Escape") {
        if (viewportRef.current?.sketch.cancel()) return;
        store.escape();
        return;
      }
      const chord = chordFromEvent(e);
      if (!chord) return;
      const action = actionForChord(store.settings.value.keymap, chord);
      if (!action) return;
      e.preventDefault();
      runAction(action);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function Editor() {
  useHotkeys();
  return (
    <div class="editor">
      <MenuBar />
      <Toolbar />
      <div class="workspace">
        <Hierarchy />
        <ViewportHost />
      </div>
      <StatusBar />
    </div>
  );
}
