// File handling: where documents live, autosave, the recent list and app settings.
//
// A part that was never saved by the user autosaves to <data>/autosave/<uuid>.supahcad.
// Once the user saves it somewhere, autosave writes to that file instead and the temp
// copy is deleted.
import { joinPath, type Platform } from "../platform/platform";
import type { CadDocument } from "./model";
import { addRecent, lobbyItems, loadRecent, removeRecent, type LobbyItem, type RecentEntry } from "./recent";
import { FILE_EXTENSION, nameFromPath, parseDocument, peekDocument, serializeDocument } from "./serialization";
import { loadSettings, type Settings } from "./settings";

export class Workspace {
  private dataDir = "";
  recent: RecentEntry[] = [];

  constructor(readonly platform: Platform) {}

  async init(): Promise<Settings> {
    this.dataDir = await this.platform.dataDir();
    this.recent = loadRecent(await this.readJson("recent.json"));
    return loadSettings(await this.readJson("settings.json"));
  }

  get autosaveDir(): string {
    return joinPath(this.dataDir, "autosave");
  }

  autosavePath(doc: Pick<CadDocument, "id">): string {
    return joinPath(this.autosaveDir, `${doc.id}.${FILE_EXTENSION}`);
  }

  isAutosavePath(path: string): boolean {
    return path.startsWith(this.autosaveDir);
  }

  private async readJson(name: string): Promise<unknown> {
    const path = joinPath(this.dataDir, name);
    try {
      if (!(await this.platform.fileExists(path))) return null;
      return JSON.parse(await this.platform.readText(path));
    } catch {
      return null;
    }
  }

  private writeJson(name: string, value: unknown): Promise<void> {
    return this.platform.writeText(joinPath(this.dataDir, name), JSON.stringify(value, null, 2));
  }

  saveSettings(settings: Settings): Promise<void> {
    return this.writeJson("settings.json", settings);
  }

  /** Writes the document where it belongs: its saved file, or the autosave folder. */
  async autosave(doc: CadDocument, filePath: string | null): Promise<string> {
    const path = filePath ?? this.autosavePath(doc);
    await this.platform.writeText(path, serializeDocument(doc));
    return path;
  }

  /** The user picked a real location: write there, forget the temp copy, remember it. */
  async saveAs(doc: CadDocument, path: string): Promise<CadDocument> {
    const named = { ...doc, name: nameFromPath(path) };
    await this.platform.writeText(path, serializeDocument(named));
    await this.platform.deleteFile(this.autosavePath(doc));
    await this.touchRecent(path, named.name);
    return named;
  }

  async open(path: string): Promise<CadDocument> {
    const doc = parseDocument(await this.platform.readText(path));
    if (!this.isAutosavePath(path)) await this.touchRecent(path, doc.name);
    return doc;
  }

  async touchRecent(path: string, name: string): Promise<void> {
    this.recent = addRecent(this.recent, { path, name, openedAt: new Date().toISOString() });
    await this.writeJson("recent.json", this.recent);
  }

  async forgetRecent(path: string): Promise<void> {
    this.recent = removeRecent(this.recent, path);
    await this.writeJson("recent.json", this.recent);
  }

  async deleteAutosave(path: string): Promise<void> {
    if (this.isAutosavePath(path)) await this.platform.deleteFile(path);
  }

  /** Everything the lobby shows. Saved files that went missing are dropped from the list. */
  async lobby(): Promise<LobbyItem[]> {
    const saved: LobbyItem[] = [];
    for (const r of this.recent) {
      if (!(await this.platform.fileExists(r.path))) continue;
      let thumbnail: string | undefined;
      let when = r.openedAt;
      try {
        const head = peekDocument(await this.platform.readText(r.path));
        thumbnail = head?.thumbnail;
        if (head?.modifiedAt && head.modifiedAt > when) when = head.modifiedAt;
      } catch {
        /* unreadable: still listed, opening will explain */
      }
      saved.push({ kind: "saved", path: r.path, name: r.name, when, thumbnail });
    }
    const unsaved: LobbyItem[] = [];
    const entries = await this.platform.listDir(this.autosaveDir);
    for (const e of entries) {
      if (!e.name.toLowerCase().endsWith(`.${FILE_EXTENSION}`)) continue;
      const head = peekDocument(await this.platform.readText(e.path));
      if (!head) continue;
      unsaved.push({
        kind: "unsaved",
        path: e.path,
        name: head.name,
        when: head.modifiedAt,
        thumbnail: head.thumbnail,
      });
    }
    return lobbyItems(saved, unsaved);
  }
}
