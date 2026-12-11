import { invoke } from "@tauri-apps/api/core";
import { open, save } from "@tauri-apps/plugin-dialog";
import type { DirEntry, FileFilter, Platform } from "./platform";

interface RawEntry {
  path: string;
  name: string;
  modified_ms: number;
  size: number;
}

export class TauriPlatform implements Platform {
  readonly isDesktop = true;
  private dir: Promise<string> | null = null;

  dataDir() {
    this.dir ??= invoke<string>("data_dir");
    return this.dir;
  }
  readText(path: string) {
    return invoke<string>("read_text", { path });
  }
  writeText(path: string, contents: string) {
    return invoke<void>("write_text", { path, contents });
  }
  writeBytes(path: string, bytes: Uint8Array) {
    return invoke<void>("write_bytes", bytes, { headers: { path: encodeURIComponent(path) } });
  }
  deleteFile(path: string) {
    return invoke<void>("delete_file", { path });
  }
  fileExists(path: string) {
    return invoke<boolean>("file_exists", { path });
  }
  async listDir(path: string): Promise<DirEntry[]> {
    const raw = await invoke<RawEntry[]>("list_dir", { path });
    return raw.map((e) => ({ path: e.path, name: e.name, modifiedMs: e.modified_ms, size: e.size }));
  }
  async openDialog(title: string, filters: FileFilter[]) {
    const r = await open({ title, filters, multiple: false, directory: false });
    return typeof r === "string" ? r : null;
  }
  async saveDialog(title: string, defaultPath: string, filters: FileFilter[]) {
    return (await save({ title, defaultPath, filters })) ?? null;
  }
  launchFile() {
    return invoke<string | null>("launch_file");
  }
}

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
