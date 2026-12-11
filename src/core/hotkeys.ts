// Remappable keyboard shortcuts. A chord is a string like "Ctrl+Shift+S".

export type ActionId =
  | "file.new"
  | "file.open"
  | "file.save"
  | "file.saveAs"
  | "file.export"
  | "file.close"
  | "app.settings"
  | "edit.undo"
  | "edit.redo"
  | "edit.delete"
  | "edit.rename"
  | "view.iso"
  | "view.top"
  | "view.bottom"
  | "view.front"
  | "view.back"
  | "view.right"
  | "view.left"
  | "view.fit"
  | "view.normal"
  | "tool.sketch"
  | "tool.line"
  | "tool.rectangle"
  | "tool.circle"
  | "tool.arc"
  | "tool.polygon"
  | "tool.dimension"
  | "tool.construction"
  | "tool.extrude"
  | "tool.chamfer"
  | "tool.fillet"
  | "tool.hole"
  | "sketch.done";

export type Keymap = Record<ActionId, string | null>;

export interface ActionInfo {
  id: ActionId;
  label: string;
  group: "File" | "Edit" | "View" | "Sketch" | "3D";
  defaultChord: string | null;
}

export const ACTIONS: ActionInfo[] = [
  { id: "file.new", label: "New part", group: "File", defaultChord: "Ctrl+N" },
  { id: "file.open", label: "Open", group: "File", defaultChord: "Ctrl+O" },
  { id: "file.save", label: "Save", group: "File", defaultChord: "Ctrl+S" },
  { id: "file.saveAs", label: "Save as", group: "File", defaultChord: "Ctrl+Shift+S" },
  { id: "file.export", label: "Export STL / OBJ", group: "File", defaultChord: "Ctrl+E" },
  { id: "file.close", label: "Close to lobby", group: "File", defaultChord: "Ctrl+W" },
  { id: "app.settings", label: "Settings", group: "File", defaultChord: "Ctrl+," },
  { id: "edit.undo", label: "Undo", group: "Edit", defaultChord: "Ctrl+Z" },
  { id: "edit.redo", label: "Redo", group: "Edit", defaultChord: "Ctrl+Y" },
  { id: "edit.delete", label: "Delete", group: "Edit", defaultChord: "Delete" },
  { id: "edit.rename", label: "Rename", group: "Edit", defaultChord: "F2" },
  { id: "view.iso", label: "Isometric", group: "View", defaultChord: "0" },
  { id: "view.front", label: "Front", group: "View", defaultChord: "1" },
  { id: "view.back", label: "Back", group: "View", defaultChord: "Ctrl+1" },
  { id: "view.right", label: "Right", group: "View", defaultChord: "3" },
  { id: "view.left", label: "Left", group: "View", defaultChord: "Ctrl+3" },
  { id: "view.top", label: "Top", group: "View", defaultChord: "7" },
  { id: "view.bottom", label: "Bottom", group: "View", defaultChord: "Ctrl+7" },
  { id: "view.fit", label: "Zoom to fit", group: "View", defaultChord: "F" },
  { id: "view.normal", label: "Look at sketch", group: "View", defaultChord: "N" },
  { id: "tool.sketch", label: "New sketch", group: "Sketch", defaultChord: "Shift+S" },
  { id: "tool.line", label: "Line", group: "Sketch", defaultChord: "L" },
  { id: "tool.rectangle", label: "Rectangle", group: "Sketch", defaultChord: "R" },
  { id: "tool.circle", label: "Circle", group: "Sketch", defaultChord: "C" },
  { id: "tool.arc", label: "Arc", group: "Sketch", defaultChord: "A" },
  { id: "tool.polygon", label: "Polygon", group: "Sketch", defaultChord: "P" },
  { id: "tool.dimension", label: "Dimension", group: "Sketch", defaultChord: "D" },
  { id: "tool.construction", label: "Toggle construction", group: "Sketch", defaultChord: "Q" },
  { id: "sketch.done", label: "Finish sketch", group: "Sketch", defaultChord: "Ctrl+Enter" },
  { id: "tool.extrude", label: "Extrude", group: "3D", defaultChord: "Shift+E" },
  { id: "tool.chamfer", label: "Chamfer", group: "3D", defaultChord: "Shift+C" },
  { id: "tool.fillet", label: "Fillet", group: "3D", defaultChord: "Shift+F" },
  { id: "tool.hole", label: "Hole", group: "3D", defaultChord: "Shift+H" },
];

export const ACTION_BY_ID = Object.fromEntries(ACTIONS.map((a) => [a.id, a])) as Record<ActionId, ActionInfo>;

export function defaultKeymap(): Keymap {
  return Object.fromEntries(ACTIONS.map((a) => [a.id, a.defaultChord])) as Keymap;
}

/** Merges a saved keymap over the defaults, ignoring unknown actions and junk values. */
export function loadKeymap(saved: unknown): Keymap {
  const map = defaultKeymap();
  if (typeof saved !== "object" || saved === null) return map;
  for (const [k, v] of Object.entries(saved)) {
    if (k in map && (typeof v === "string" || v === null)) map[k as ActionId] = v;
  }
  return map;
}

export interface KeyLike {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}

const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph", "CapsLock"]);

/** Turns a key event into a chord, or null for a bare modifier press. */
export function chordFromEvent(e: KeyLike): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  let key: string;
  if (e.code.startsWith("Key")) key = e.code.slice(3);
  else if (e.code.startsWith("Digit")) key = e.code.slice(5);
  else if (e.code.startsWith("Numpad") && /^Numpad\d$/.test(e.code)) key = e.code.slice(6);
  else if (e.key === " ") key = "Space";
  else if (e.key.length === 1) key = e.key.toUpperCase();
  else key = e.key;
  const mods: string[] = [];
  if (e.ctrlKey || e.metaKey) mods.push("Ctrl");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  return [...mods, key].join("+");
}

export function actionForChord(map: Keymap, chord: string): ActionId | null {
  for (const a of ACTIONS) if (map[a.id] === chord) return a.id;
  return null;
}

/** Keys the app needs for itself and that cannot be bound. */
export const RESERVED_CHORDS = new Set(["Escape", "Space", "Enter", "Tab"]);

export interface RebindResult {
  map: Keymap;
  /** Actions that lost their shortcut because the chord moved to the new action. */
  unbound: ActionId[];
}

/** Binds chord to action. Any other action using that chord becomes unbound. */
export function rebind(map: Keymap, action: ActionId, chord: string | null): RebindResult {
  const next = { ...map };
  const unbound: ActionId[] = [];
  if (chord !== null) {
    for (const a of ACTIONS) {
      if (a.id !== action && next[a.id] === chord) {
        next[a.id] = null;
        unbound.push(a.id);
      }
    }
  }
  next[action] = chord;
  return { map: next, unbound };
}

/** What rebinding would displace, so the UI can warn before applying. */
export function conflictsFor(map: Keymap, action: ActionId, chord: string): ActionId[] {
  return ACTIONS.filter((a) => a.id !== action && map[a.id] === chord).map((a) => a.id);
}
