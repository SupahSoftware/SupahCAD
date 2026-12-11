// Browser stand in for `npm run dev`: files live in localStorage, dialogs use prompt(),
// and exports download through the browser.
import { MemoryPlatform } from "./platform";

const KEY = "supahcad-dev-fs";

export class BrowserPlatform extends MemoryPlatform {
  constructor() {
    super("/data");
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, string>;
      for (const [p, data] of Object.entries(saved)) this.files.set(p, { data, modifiedMs: Date.now() });
    } catch {
      /* start empty */
    }
  }

  private persist() {
    const out: Record<string, string> = {};
    for (const [p, f] of this.files) if (typeof f.data === "string") out[p] = f.data;
    localStorage.setItem(KEY, JSON.stringify(out));
  }

  override async writeText(path: string, text: string) {
    await super.writeText(path, text);
    this.persist();
  }

  override async writeBytes(path: string, bytes: Uint8Array) {
    const blob = new Blob([bytes.slice().buffer]);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = path.split("/").pop() ?? "export";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  override async deleteFile(path: string) {
    await super.deleteFile(path);
    this.persist();
  }

  override async openDialog() {
    const names = [...this.files.keys()].filter((p) => p.startsWith("/files/"));
    const pick = prompt(`Open which file?\n${names.join("\n")}`, names[0] ?? "");
    return pick || null;
  }

  override async saveDialog(_title: string, defaultPath: string) {
    const name = prompt("Save as", defaultPath.split(/[\\/]/).pop() ?? defaultPath);
    return name ? `/files/${name}` : null;
  }
}
