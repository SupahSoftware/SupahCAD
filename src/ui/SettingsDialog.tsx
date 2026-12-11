import { useEffect, useState } from "preact/hooks";
import { ACTION_BY_ID, ACTIONS, chordFromEvent, conflictsFor, defaultKeymap, rebind, RESERVED_CHORDS, type ActionId } from "../core/hotkeys";
import { LENGTH_UNIT_LABELS, LENGTH_UNITS, PRECISION_OPTIONS, type LengthUnit } from "../core/units";
import * as store from "../app/store";
import { Button, Dialog, Segmented, Switch } from "./common";
import { Icon } from "./icons";

function KeyRecorder({ action, onDone }: { action: ActionId; onDone: () => void }) {
  const [pending, setPending] = useState<{ chord: string; conflicts: ActionId[] } | null>(null);
  const [note, setNote] = useState("Press the new shortcut…");
  useEffect(() => {
    if (pending) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") return onDone();
      const chord = chordFromEvent(e);
      if (!chord) return;
      if (RESERVED_CHORDS.has(chord)) return setNote(`${chord} is used by SupahCAD itself. Pick another.`);
      const conflicts = conflictsFor(store.settings.value.keymap, action, chord);
      if (conflicts.length) setPending({ chord, conflicts });
      else apply(chord);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [pending]);

  const apply = (chord: string | null) => {
    const r = rebind(store.settings.value.keymap, action, chord);
    void store.updateSettings({ keymap: r.map });
    if (r.unbound.length) store.toast(`${r.unbound.map((a) => ACTION_BY_ID[a].label).join(", ")} no longer has a shortcut`);
    onDone();
  };

  if (pending) {
    return (
      <div class="key-warning">
        <Icon name="warning" />
        <span>
          <b>{pending.chord}</b> is used by <b>{pending.conflicts.map((a) => ACTION_BY_ID[a].label).join(", ")}</b>. Use it here and remove it from there?
        </span>
        <Button small variant="filled" onClick={() => apply(pending.chord)}>
          Reassign
        </Button>
        <Button small onClick={onDone}>
          Cancel
        </Button>
      </div>
    );
  }
  return (
    <div class="key-recording">
      <span>{note}</span>
      <Button small onClick={() => apply(null)}>
        Clear
      </Button>
      <Button small onClick={onDone}>
        Cancel
      </Button>
    </div>
  );
}

export function SettingsDialog() {
  const s = store.settings.value;
  const [tab, setTab] = useState<"general" | "keys">("general");
  const [recording, setRecording] = useState<ActionId | null>(null);
  const close = () => (store.dialog.value = null);
  const groups = [...new Set(ACTIONS.map((a) => a.group))];
  return (
    <Dialog title="Settings" onClose={recording ? () => setRecording(null) : close} wide actions={<Button variant="filled" onClick={close}>Done</Button>}>
      <div class="settings-tabs">
        <Segmented
          value={tab}
          options={[
            { value: "general", label: "General" },
            { value: "keys", label: "Keyboard shortcuts" },
          ]}
          onChange={setTab}
        />
      </div>
      {tab === "general" ? (
        <div class="settings-body">
          <div class="field">
            <label>Default unit (used when you type a plain number like "1.5")</label>
            <select value={s.defaultUnit} onChange={(e) => void store.updateSettings({ defaultUnit: (e.target as HTMLSelectElement).value as LengthUnit })}>
              {LENGTH_UNITS.map((u) => (
                <option key={u} value={u}>
                  {LENGTH_UNIT_LABELS[u]}
                </option>
              ))}
            </select>
          </div>
          <div class="field">
            <label>Decimal precision shown</label>
            <select value={s.precision} onChange={(e) => void store.updateSettings({ precision: Number((e.target as HTMLSelectElement).value) })}>
              {PRECISION_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {(0.1 ** p).toFixed(p)}
                </option>
              ))}
            </select>
          </div>
          <div class="field">
            <label>Theme</label>
            <Segmented
              value={s.theme}
              options={[
                { value: "dark", label: "Dark" },
                { value: "light", label: "Light" },
              ]}
              onChange={(theme) => void store.updateSettings({ theme })}
            />
          </div>
          <Switch label="Show the origin planes" on={s.showPlanes} onChange={(showPlanes) => void store.updateSettings({ showPlanes })} />
          <Switch label="Show the origin axes" on={s.showOrigin} onChange={(showOrigin) => void store.updateSettings({ showOrigin })} />
        </div>
      ) : (
        <div class="settings-body keys">
          <div class="keys-head">
            <span class="muted">Click a shortcut to change it. Esc, Space, Enter and Tab are reserved.</span>
            <Button small icon="undo" onClick={() => void store.updateSettings({ keymap: defaultKeymap() })}>
              Reset all
            </Button>
          </div>
          {groups.map((g) => (
            <div key={g}>
              <div class="keys-group">{g}</div>
              {ACTIONS.filter((a) => a.group === g).map((a) => {
                const chord = s.keymap[a.id];
                return (
                  <div key={a.id} class="key-row">
                    <span class="key-label">{a.label}</span>
                    {recording === a.id ? (
                      <KeyRecorder action={a.id} onDone={() => setRecording(null)} />
                    ) : (
                      <>
                        {!chord && (
                          <span class="chip warn" title="This command has no shortcut">
                            No shortcut
                          </span>
                        )}
                        <button class="key-chord" onClick={() => setRecording(a.id)}>
                          {chord ?? "Set…"}
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </Dialog>
  );
}
