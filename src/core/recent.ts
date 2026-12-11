// The lobby's list of files: parts the user saved, plus unsaved autosaves.

export interface RecentEntry {
  path: string;
  name: string;
  openedAt: string;
}

export const RECENT_LIMIT = 20;

function samePath(a: string, b: string): boolean {
  return a.replace(/\//g, "\\").toLowerCase() === b.replace(/\//g, "\\").toLowerCase();
}

/** Moves (or adds) an entry to the top, dropping duplicates and the oldest past the limit. */
export function addRecent(list: RecentEntry[], entry: RecentEntry, limit = RECENT_LIMIT): RecentEntry[] {
  return [entry, ...list.filter((e) => !samePath(e.path, entry.path))].slice(0, limit);
}

export function removeRecent(list: RecentEntry[], path: string): RecentEntry[] {
  return list.filter((e) => !samePath(e.path, path));
}

export function loadRecent(raw: unknown): RecentEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is RecentEntry =>
      typeof e === "object" && e !== null && typeof e.path === "string" && typeof e.name === "string" &&
      typeof e.openedAt === "string",
  );
}

export interface LobbyItem {
  kind: "saved" | "unsaved";
  path: string;
  name: string;
  /** ISO time used for sorting and display. */
  when: string;
  thumbnail?: string;
}

/** Unsaved autosaves first (they are the ones you can lose), then saved files, newest first. */
export function lobbyItems(saved: LobbyItem[], unsaved: LobbyItem[]): LobbyItem[] {
  const byTime = (a: LobbyItem, b: LobbyItem) => b.when.localeCompare(a.when);
  return [...[...unsaved].sort(byTime), ...[...saved].sort(byTime)];
}
