import { describe, expect, it } from "vitest";
import { formatLength, formatMm, parseAngle, parseLength, roundTo, toMm, toRad } from "./units";

function mm(text: string, unit: Parameters<typeof parseLength>[1] = "in") {
  const r = parseLength(text, unit);
  if (!r.ok) throw new Error(r.error);
  return toMm(r.value);
}

describe("parseLength", () => {
  it("uses the default unit for bare numbers", () => {
    expect(parseLength("1", "in")).toEqual({ ok: true, value: { value: 1, unit: "in" } });
    expect(parseLength("1.0", "mm")).toEqual({ ok: true, value: { value: 1, unit: "mm" } });
    expect(parseLength(".5", "in")).toEqual({ ok: true, value: { value: 0.5, unit: "in" } });
  });

  it("accepts units with or without spaces, singular or plural", () => {
    for (const t of ["1mm", "1 mm", "1 millimeter", "1 millimetres"]) expect(mm(t)).toBeCloseTo(1);
    for (const t of ["1 yard", "1yd", "1 yards"]) expect(mm(t)).toBeCloseTo(914.4);
    expect(mm("1.1 yards")).toBeCloseTo(1005.84);
    expect(mm("2 ft")).toBeCloseTo(609.6);
    expect(mm("3 cm")).toBeCloseTo(30);
    expect(mm("0.5 m")).toBeCloseTo(500);
    expect(mm('2"', "mm")).toBeCloseTo(50.8);
    expect(mm("1 IN", "mm")).toBeCloseTo(25.4);
  });

  it("keeps the unit the user typed", () => {
    expect(parseLength("1.1 yards", "in")).toEqual({ ok: true, value: { value: 1.1, unit: "yd" } });
  });

  it("handles fractions and mixed numbers", () => {
    expect(mm("1/2")).toBeCloseTo(12.7);
    expect(mm("1 1/2 in")).toBeCloseTo(38.1);
    expect(mm("-1/4", "mm")).toBeCloseTo(-0.25);
  });

  it("adds compound lengths and keeps the first unit", () => {
    const r = parseLength("1 ft 6 in", "mm");
    expect(r).toEqual({ ok: true, value: { value: 1.5, unit: "ft" } });
    expect(mm("5' 3\"")).toBeCloseTo(5 * 304.8 + 3 * 25.4);
  });

  it("rejects junk", () => {
    expect(parseLength("", "in").ok).toBe(false);
    expect(parseLength("abc", "in").ok).toBe(false);
    expect(parseLength("1 parsec", "in").ok).toBe(false);
    expect(parseLength("1 2", "in").ok).toBe(false);
  });
});

describe("parseAngle", () => {
  it("defaults to degrees", () => {
    const r = parseAngle("45");
    expect(r.ok && toRad(r.value)).toBeCloseTo(Math.PI / 4);
  });
  it("understands units", () => {
    const r = parseAngle("0.5 rad");
    expect(r.ok && toRad(r.value)).toBeCloseTo(0.5);
    const d = parseAngle("90°");
    expect(d.ok && toRad(d.value)).toBeCloseTo(Math.PI / 2);
  });
});

describe("formatting", () => {
  it("rounds to the configured precision", () => {
    expect(roundTo(0.1 + 0.2, 3)).toBe(0.3);
    expect(roundTo(1.00049, 3)).toBe(1);
    expect(roundTo(1.0005, 3)).toBe(1.001);
    expect(roundTo(-0.0001, 3)).toBe(0);
    expect(formatLength({ value: 1.23456, unit: "in" }, 4)).toBe("1.2346 in");
    expect(formatMm(25.4, "in", 3)).toBe("1.000 in");
  });
});
