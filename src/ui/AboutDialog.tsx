import licenses from "../generated/licenses.json";
import * as store from "../app/store";
import { Button, Dialog } from "./common";

declare const __APP_VERSION__: string;

export function AboutDialog() {
  const close = () => (store.dialog.value = null);
  return (
    <Dialog title="About SupahCAD" onClose={close} wide actions={<Button variant="filled" onClick={close}>Close</Button>}>
      <p>
        SupahCAD {__APP_VERSION__} is free software, licensed under the GNU General Public License v3.0. You can use it for
        anything, share it, and change it. Source code: github.com/SupahSoftware/SupahCAD
      </p>
      <p>It is built on these open source projects. Full license texts ship with the installer in THIRD_PARTY_NOTICES.md.</p>
      <table class="license-table">
        <thead>
          <tr>
            <th>Component</th>
            <th>Version</th>
            <th>License</th>
          </tr>
        </thead>
        <tbody>
          {licenses.map((l) => (
            <tr key={l.name}>
              <td title={l.note ?? l.url}>{l.name}</td>
              <td>{l.version}</td>
              <td>{l.license}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p class="muted small">
        Open CASCADE Technology and FreeCAD's planegcs solver are LGPL licensed and ship as separate WebAssembly files you
        can replace with your own builds.
      </p>
    </Dialog>
  );
}
