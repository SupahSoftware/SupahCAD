import { render } from "preact";
import occWasm from "replicad-opencascadejs/wasm?url";
import gcsWasm from "@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url";
import "./styles/theme.css";
import "./styles/components.css";
import "./styles/app.css";
import { App } from "./ui/App";
import { boot, flushAutosave, loadingText } from "./app/store";
import { BrowserPlatform } from "./platform/browser";
import { isTauri, TauriPlatform } from "./platform/tauri";

render(<App />, document.getElementById("app")!);

async function start() {
  const platform = isTauri() ? new TauriPlatform() : new BrowserPlatform();
  if (isTauri()) {
    // Write any pending autosave before the window closes.
    const { getCurrentWindow } = await import("@tauri-apps/api/window");
    void getCurrentWindow().onCloseRequested(async () => {
      await flushAutosave();
    });
  }
  window.addEventListener("beforeunload", () => void flushAutosave());
  await boot(platform, { occ: occWasm, gcs: gcsWasm });
}

start().catch((e) => {
  console.error(e);
  loadingText.value = `SupahCAD could not start: ${e instanceof Error ? e.message : String(e)}`;
});
