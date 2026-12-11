// What the app needs from the OS. The desktop build uses Tauri; `npm run dev` in a plain
// browser uses an in-memory stand in so the UI can be worked on without the native shell.

export interface DirEntry {
  path: string;
  name: string;
  modifiedMs: number;
  size: number;
}

export interface FileFilter {
  name: string;
  extensions: string[];
}

export interface Platform {
  readonly isDesktop: boolean;
  dataDir(): Promise<string>;
  readText(path: string): Promise<string>;
  writeText(path: string, text: string): Promise<void>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;
  deleteFile(path: string): Promise<void>;
  fileExists(path: string): Promise<boolean>;
  listDir(path: string): Promise<DirEntry[]>;
  openDialog(title: string, filters: FileFilter[]): Promise<string | null>;
  saveDialog(title: string, defaultPath: string, filters: FileFilter[]): Promise<string | null>;
  launchFile(): Promise<string | null>;
}

export function joinPath(dir: string, name: string): string {
  const sep = dir.includes("\\") ? "\\" : "/";
  return dir.endsWith(sep) ? dir + name : dir + sep + name;
}

/** In-memory file system, used in the browser dev build and in tests. */
export class MemoryPlatform implements Platform {
  readonly isDesktop = false;
  files = new Map<string, { data: string | Uint8Array; modifiedMs: number }>();
  /** What the next save/open dialog returns (tests and the browser build set this). */
  nextDialogPath: string | null = null;
  private clock = 1;

  constructor(private readonly root = "/data") {}

  async dataDir() {
    return this.root;
  }
  async readText(path: string) {
    const f = this.files.get(path);
    if (!f) throw new Error(`File not found: ${path}`);
    return typeof f.data === "string" ? f.data : new TextDecoder().decode(f.data);
  }
  async writeText(path: string, text: string) {
    this.files.set(path, { data: text, modifiedMs: this.clock++ });
  }
  async writeBytes(path: string, bytes: Uint8Array) {
    this.files.set(path, { data: bytes, modifiedMs: this.clock++ });
  }
  async deleteFile(path: string) {
    this.files.delete(path);
  }
  async fileExists(path: string) {
    return this.files.has(path);
  }
  async listDir(path: string) {
    const prefix = path.endsWith("/") ? path : path + "/";
    return [...this.files.entries()]
      .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes("/"))
      .map(([p, f]) => ({
        path: p,
        name: p.slice(prefix.length),
        modifiedMs: f.modifiedMs,
        size: typeof f.data === "string" ? f.data.length : f.data.byteLength,
      }));
  }
  async openDialog(_title: string, _filters: FileFilter[]): Promise<string | null> {
    return this.takeDialog();
  }
  async saveDialog(_title: string, _defaultPath: string, _filters: FileFilter[]): Promise<string | null> {
    return this.takeDialog();
  }
  async launchFile() {
    return null;
  }
  private takeDialog() {
    const p = this.nextDialogPath;
    this.nextDialogPath = null;
    return p;
  }
}
