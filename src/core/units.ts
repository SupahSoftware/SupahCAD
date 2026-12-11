// Length and angle units. Everything geometric is computed in millimeters and radians;
// user-entered values keep the unit they were typed in so files stay exact.

export type LengthUnit = "mm" | "cm" | "m" | "in" | "ft" | "yd";
export type AngleUnit = "deg" | "rad";

export interface Length {
  value: number;
  unit: LengthUnit;
}

export interface Angle {
  value: number;
  unit: AngleUnit;
}

export const LENGTH_UNITS: LengthUnit[] = ["mm", "cm", "m", "in", "ft", "yd"];

export const LENGTH_UNIT_LABELS: Record<LengthUnit, string> = {
  mm: "Millimeters (mm)",
  cm: "Centimeters (cm)",
  m: "Meters (m)",
  in: "Inches (in)",
  ft: "Feet (ft)",
  yd: "Yards (yd)",
};

const MM_PER: Record<LengthUnit, number> = {
  mm: 1,
  cm: 10,
  m: 1000,
  in: 25.4,
  ft: 304.8,
  yd: 914.4,
};

const LENGTH_ALIASES: Record<string, LengthUnit> = {
  mm: "mm", millimeter: "mm", millimeters: "mm", millimetre: "mm", millimetres: "mm",
  cm: "cm", centimeter: "cm", centimeters: "cm", centimetre: "cm", centimetres: "cm",
  m: "m", meter: "m", meters: "m", metre: "m", metres: "m",
  in: "in", inch: "in", inches: "in", '"': "in", "''": "in",
  ft: "ft", foot: "ft", feet: "ft", "'": "ft",
  yd: "yd", yds: "yd", yard: "yd", yards: "yd",
};

const ANGLE_ALIASES: Record<string, AngleUnit> = {
  deg: "deg", degs: "deg", degree: "deg", degrees: "deg", "°": "deg",
  rad: "rad", rads: "rad", radian: "rad", radians: "rad",
};

export function toMm(length: Length): number {
  return length.value * MM_PER[length.unit];
}

export function fromMm(mm: number, unit: LengthUnit): number {
  return mm / MM_PER[unit];
}

export function lengthFromMm(mm: number, unit: LengthUnit): Length {
  return { value: fromMm(mm, unit), unit };
}

export function toRad(angle: Angle): number {
  return angle.unit === "rad" ? angle.value : (angle.value * Math.PI) / 180;
}

export function deg(value: number): Angle {
  return { value, unit: "deg" };
}

export function len(value: number, unit: LengthUnit): Length {
  return { value, unit };
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

// A number: 1, 1.5, .5, -2, 1e3, or a fraction like 1/2, or a mixed number like 1 1/2.
const NUMBER = String.raw`[+-]?(?:\d+\s+\d+\/\d+|\d+\/\d+|(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)`;
const TERM = new RegExp(String.raw`^\s*(${NUMBER})\s*([a-z°"']*)\s*`, "i");

function parseNumber(text: string): number {
  const t = text.trim();
  const mixed = /^([+-]?)(\d+)\s+(\d+)\/(\d+)$/.exec(t);
  if (mixed) {
    const sign = mixed[1] === "-" ? -1 : 1;
    return sign * (Number(mixed[2]) + Number(mixed[3]) / Number(mixed[4]));
  }
  const frac = /^([+-]?\d+)\/(\d+)$/.exec(t);
  if (frac) return Number(frac[1]) / Number(frac[2]);
  return Number(t);
}

/** Splits "1 ft 6 in" or "5' 3\"" into [number, unit text] terms. */
function terms(text: string): [number, string][] | null {
  let rest = text.trim();
  if (!rest) return null;
  const out: [number, string][] = [];
  while (rest.length) {
    const m = TERM.exec(rest);
    if (!m || m[0].length === 0) return null;
    const n = parseNumber(m[1]);
    if (!Number.isFinite(n)) return null;
    out.push([n, m[2].toLowerCase()]);
    rest = rest.slice(m[0].length);
  }
  return out;
}

/**
 * Parses what a user typed into a length field. Bare numbers use the default unit.
 * Several terms add up ("1 ft 6 in"); the result keeps the first term's unit.
 */
export function parseLength(text: string, defaultUnit: LengthUnit): ParseResult<Length> {
  const parts = terms(text);
  if (!parts) return { ok: false, error: `"${text.trim()}" is not a length` };
  let unit: LengthUnit | null = null;
  let mm = 0;
  for (const [n, u] of parts) {
    const resolved = u === "" ? defaultUnit : LENGTH_ALIASES[u];
    if (!resolved) return { ok: false, error: `Unknown unit "${u}"` };
    if (u === "" && parts.length > 1) return { ok: false, error: "Give each part a unit" };
    unit ??= resolved;
    mm += n * MM_PER[resolved];
  }
  return { ok: true, value: { value: fromMm(mm, unit!), unit: unit! } };
}

export function parseAngle(text: string, defaultUnit: AngleUnit = "deg"): ParseResult<Angle> {
  const parts = terms(text);
  if (!parts || parts.length !== 1) return { ok: false, error: `"${text.trim()}" is not an angle` };
  const [n, u] = parts[0];
  const unit = u === "" ? defaultUnit : ANGLE_ALIASES[u];
  if (!unit) return { ok: false, error: `Unknown angle unit "${u}"` };
  return { ok: true, value: { value: n, unit } };
}

/** Rounds to the given number of decimals, trimming float noise like 0.30000000000000004. */
export function roundTo(value: number, decimals: number): number {
  const f = 10 ** decimals;
  const r = Math.round((value + Number.EPSILON * Math.sign(value)) * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

export function formatNumber(value: number, decimals: number): string {
  return roundTo(value, decimals).toFixed(decimals);
}

const SHORT: Record<LengthUnit, string> = { mm: "mm", cm: "cm", m: "m", in: "in", ft: "ft", yd: "yd" };

export function formatLength(length: Length, decimals: number): string {
  return `${formatNumber(length.value, decimals)} ${SHORT[length.unit]}`;
}

/** Formats a raw mm value in the user's display unit. */
export function formatMm(mm: number, unit: LengthUnit, decimals: number): string {
  return formatLength(lengthFromMm(mm, unit), decimals);
}

export function formatAngle(angle: Angle, decimals: number): string {
  return angle.unit === "deg"
    ? `${formatNumber(angle.value, decimals)}°`
    : `${formatNumber(angle.value, decimals)} rad`;
}

/** Precision setting: how many decimals to show (3 means 0.001). */
export const PRECISION_OPTIONS = [1, 2, 3, 4] as const;
