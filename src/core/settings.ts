// User settings, stored as settings.json in the app data folder.
import { loadKeymap, type Keymap } from "./hotkeys";
import { LENGTH_UNITS, PRECISION_OPTIONS, type LengthUnit } from "./units";

export type Theme = "dark" | "light";

export interface Settings {
  theme: Theme;
  defaultUnit: LengthUnit;
  /** Decimals shown for lengths and angles: 3 means 0.001. */
  precision: number;
  keymap: Keymap;
  showPlanes: boolean;
  showOrigin: boolean;
}

export function defaultSettings(): Settings {
  return {
    theme: "dark",
    defaultUnit: "in",
    precision: 3,
    keymap: loadKeymap(null),
    showPlanes: true,
    showOrigin: true,
  };
}

/** Reads saved settings, falling back to defaults for anything missing or invalid. */
export function loadSettings(raw: unknown): Settings {
  const s = defaultSettings();
  if (typeof raw !== "object" || raw === null) return s;
  const r = raw as Record<string, unknown>;
  if (r.theme === "dark" || r.theme === "light") s.theme = r.theme;
  if (LENGTH_UNITS.includes(r.defaultUnit as LengthUnit)) s.defaultUnit = r.defaultUnit as LengthUnit;
  if ((PRECISION_OPTIONS as readonly number[]).includes(r.precision as number)) s.precision = r.precision as number;
  if (typeof r.showPlanes === "boolean") s.showPlanes = r.showPlanes;
  if (typeof r.showOrigin === "boolean") s.showOrigin = r.showOrigin;
  s.keymap = loadKeymap(r.keymap);
  return s;
}
