import { describe, expect, it } from "vitest";
import { actionForChord, chordFromEvent, conflictsFor, defaultKeymap, loadKeymap, rebind } from "./hotkeys";

const ev = (over: Partial<Parameters<typeof chordFromEvent>[0]>) => ({
  key: "a",
  code: "KeyA",
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...over,
});

describe("chordFromEvent", () => {
  it("builds chords with modifiers in a fixed order", () => {
    expect(chordFromEvent(ev({ key: "S", code: "KeyS", ctrlKey: true, shiftKey: true }))).toBe("Ctrl+Shift+S");
    expect(chordFromEvent(ev({ key: "!", code: "Digit1", shiftKey: true }))).toBe("Shift+1");
    expect(chordFromEvent(ev({ key: "F2", code: "F2" }))).toBe("F2");
    expect(chordFromEvent(ev({ key: ",", code: "Comma", ctrlKey: true }))).toBe("Ctrl+,");
  });
  it("ignores bare modifiers", () => {
    expect(chordFromEvent(ev({ key: "Control", code: "ControlLeft", ctrlKey: true }))).toBeNull();
  });
});

describe("rebind", () => {
  it("unbinds the action that used the chord before", () => {
    const map = defaultKeymap();
    expect(conflictsFor(map, "tool.line", "Ctrl+S")).toEqual(["file.save"]);
    const r = rebind(map, "tool.line", "Ctrl+S");
    expect(r.unbound).toEqual(["file.save"]);
    expect(r.map["file.save"]).toBeNull();
    expect(actionForChord(r.map, "Ctrl+S")).toBe("tool.line");
  });

  it("can clear a binding", () => {
    const r = rebind(defaultKeymap(), "file.save", null);
    expect(r.map["file.save"]).toBeNull();
    expect(r.unbound).toEqual([]);
  });

  it("default keymap has no duplicate chords", () => {
    const chords = Object.values(defaultKeymap()).filter(Boolean);
    expect(new Set(chords).size).toBe(chords.length);
  });

  it("loads saved maps over defaults and ignores junk", () => {
    const m = loadKeymap({ "file.save": "Ctrl+Alt+S", bogus: "X", "file.open": 5 });
    expect(m["file.save"]).toBe("Ctrl+Alt+S");
    expect(m["file.open"]).toBe("Ctrl+O");
    expect("bogus" in m).toBe(false);
  });
});
