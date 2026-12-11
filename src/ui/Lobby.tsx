import type { LobbyItem } from "../core/recent";
import * as store from "../app/store";
import { runAction } from "../app/actions";
import { Button, IconButton } from "./common";
import { Icon } from "./icons";

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mins = (Date.now() - d.getTime()) / 60000;
  if (mins < 1) return "Just now";
  if (mins < 60) return `${Math.round(mins)} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

function Card({ item }: { item: LobbyItem }) {
  const unsaved = item.kind === "unsaved";
  return (
    <div class="lobby-card card" role="button" tabIndex={0} onClick={() => void store.openPath(item.path)} onKeyDown={(e) => e.key === "Enter" && void store.openPath(item.path)}>
      <div class="lobby-thumb">{item.thumbnail ? <img src={item.thumbnail} alt="" /> : <Icon name="cube" />}</div>
      <div class="lobby-card-body">
        <div class="lobby-card-title">{item.name}</div>
        <div class="lobby-card-meta">
          {unsaved ? <span class="chip warn">Not saved yet</span> : <span class="chip ok">Saved</span>}
          <span class="muted">{when(item.when)}</span>
        </div>
        {!unsaved && (
          <div class="lobby-path muted" title={item.path}>
            {item.path}
          </div>
        )}
      </div>
      <div class="lobby-card-actions" onClick={(e) => e.stopPropagation()}>
        {unsaved ? (
          <IconButton small icon="trash" title="Delete this unsaved part" onClick={() => store.deleteUnsaved(item)} />
        ) : (
          <IconButton small icon="close" title="Remove from this list (keeps the file)" onClick={() => void store.forgetRecent(item)} />
        )}
      </div>
    </div>
  );
}

export function Lobby() {
  const items = store.lobbyItems.value;
  const unsaved = items.filter((i) => i.kind === "unsaved");
  const saved = items.filter((i) => i.kind === "saved");
  return (
    <div class="lobby">
      <header class="lobby-head">
        <img src="/icon.png" alt="" class="lobby-logo" />
        <div>
          <div class="lobby-title">SupahCAD</div>
          <div class="muted">Free, simple, parametric CAD</div>
        </div>
        <div class="spacer" />
        <IconButton icon="settings" title="Settings" onClick={() => runAction("app.settings")} />
        <IconButton icon="info" title="About and licenses" onClick={() => (store.dialog.value = { kind: "about" })} />
      </header>
      <div class="lobby-actions">
        <Button variant="filled" icon="add" onClick={() => void store.newDocument()}>
          New part
        </Button>
        <Button variant="tonal" icon="folder" onClick={() => void store.openWithDialog()}>
          Open…
        </Button>
      </div>
      <div class="lobby-scroll">
        {unsaved.length > 0 && (
          <section>
            <h2 class="lobby-section">
              Unsaved parts <span class="muted small">Autosaved by SupahCAD. Open one and save it to keep it somewhere of your own.</span>
            </h2>
            <div class="lobby-grid">
              {unsaved.map((i) => (
                <Card key={i.path} item={i} />
              ))}
            </div>
          </section>
        )}
        <section>
          <h2 class="lobby-section">Recent files</h2>
          {saved.length ? (
            <div class="lobby-grid">
              {saved.map((i) => (
                <Card key={i.path} item={i} />
              ))}
            </div>
          ) : (
            <div class="lobby-empty muted">Parts you save show up here.</div>
          )}
        </section>
      </div>
    </div>
  );
}
