import { useEffect } from "preact/hooks";
import { actionForChord, chordFromEvent } from "../core/hotkeys";
import { runAction } from "../app/actions";
import * as store from "../app/store";
import { isTyping } from "../viewport/Viewport";
import { AboutDialog } from "./AboutDialog";
import { Button, Dialog, Menu } from "./common";
import { Editor } from "./Editor";
import { Lobby } from "./Lobby";
import { SettingsDialog } from "./SettingsDialog";

/** File-level shortcuts work on every screen; the editor adds the rest. */
function useLobbyHotkeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (store.screen.value !== "lobby" || isTyping(e) || store.dialog.value) return;
      const chord = chordFromEvent(e);
      const action = chord && actionForChord(store.settings.value.keymap, chord);
      if (action === "file.new" || action === "file.open" || action === "app.settings") {
        e.preventDefault();
        runAction(action);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function Dialogs() {
  const d = store.dialog.value;
  if (!d) return null;
  if (d.kind === "settings") return <SettingsDialog />;
  if (d.kind === "about") return <AboutDialog />;
  const close = () => (store.dialog.value = null);
  return (
    <Dialog
      title={d.title}
      onClose={close}
      actions={
        <>
          <Button onClick={close}>Cancel</Button>
          <Button
            variant="filled"
            danger={d.danger}
            onClick={() => {
              close();
              d.onConfirm();
            }}
          >
            {d.confirmLabel}
          </Button>
        </>
      }
    >
      {d.body}
    </Dialog>
  );
}

/** Keys the embedded browser would otherwise handle (reload, print, find, zoom). */
const BROWSER_KEYS = new Set(["F5", "Ctrl+R", "Ctrl+Shift+R", "Ctrl+P", "Ctrl+F", "Ctrl+G", "Ctrl+U", "Ctrl+J", "Ctrl+=", "Ctrl+-", "Ctrl+0", "F3", "F7", "Ctrl+Shift+I", "Ctrl+Shift+J"]);

function useAppGuards() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const chord = chordFromEvent(e);
      if (chord && BROWSER_KEYS.has(chord) && actionForChord(store.settings.value.keymap, chord) === null) e.preventDefault();
    };
    // Buttons keep focus after a click; drop it so Space and Enter go to the view.
    const onUp = () => {
      const a = document.activeElement as HTMLElement | null;
      if (a?.tagName === "BUTTON") a.blur();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);
}

export function App() {
  useLobbyHotkeys();
  useAppGuards();
  const screen = store.screen.value;
  const menu = store.contextMenu.value;
  return (
    <div class="app" onContextMenu={(e) => e.preventDefault()}>
      {screen === "loading" && (
        <div class="splash">
          <img src="/icon.png" alt="" />
          <div class="splash-title">SupahCAD</div>
          <div class="muted">{store.loadingText.value}</div>
        </div>
      )}
      {screen === "lobby" && <Lobby />}
      {screen === "editor" && <Editor />}
      <Dialogs />
      {menu && <Menu x={menu.x} y={menu.y} items={menu.items} onClose={() => (store.contextMenu.value = null)} />}
      <div class="toasts" role="status">
        {store.toasts.value.map((t) => (
          <div key={t.id} class={`toast ${t.error ? "error" : ""}`}>
            {t.text}
          </div>
        ))}
      </div>
    </div>
  );
}
