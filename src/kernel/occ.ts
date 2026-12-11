// Loads Open CASCADE (WebAssembly) and hands it to replicad.
import opencascade from "replicad-opencascadejs";
import { setOC } from "replicad";

let ready: Promise<void> | null = null;

/** Pass the .wasm URL in the browser; Node finds the file on its own. */
export function initKernel(wasmUrl?: string): Promise<void> {
  ready ??= opencascade(wasmUrl ? { locateFile: () => wasmUrl } : undefined).then((oc) => {
    setOC(oc);
  });
  return ready;
}
