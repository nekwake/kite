// Small layout pieces: title bar, activity bar, status bar, resizer
import { NotificationBell } from "./Notifications";
import { isWindows } from "../lib/platform";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { t } from "../lib/i18n";

import { ReactNode, useRef } from "react";
import { Icon, IconName } from "../lib/icons";

/** Title bar with a centered command-center button, like VS Code; it opens ⌘P */
export type UpdateInfo = { version: string; progress: number | null; onInstall: () => void };

export type LayoutToggle = { icon: IconName; title: string; on: boolean; fn: () => void };

export function TitleBar({ label, onSearch, update, toggles }: { label: string; onSearch?: () => void; update?: UpdateInfo | null; toggles?: LayoutToggle[] }) {
  return (
    <div className={`titlebar ${isWindows ? "titlebar-win" : ""}`} data-tauri-drag-region>
      {isWindows && <WindowControls />}
      <div className="titlebar-right">
      {update && (
        <button
          className="update-btn"
          onClick={update.onInstall}
          disabled={update.progress !== null}
          title={`Kite ${update.version}`}
        >
          <Icon name="download" size={13} />
          {update.progress === null ? `${t("Güncelle")} · ${update.version}` : `${t("İndiriliyor")} ${update.progress}%`}
        </button>
      )}
      {toggles?.map((tg) => (
        <button key={tg.icon} className={`layout-toggle ${tg.on ? "on" : ""}`} title={t(tg.title)} aria-pressed={tg.on} onClick={tg.fn}>
          <Icon name={tg.icon} size={17} />
        </button>
      ))}
      </div>
      {onSearch ? (
        <button className="command-center" onClick={onSearch} title={t("Dosyaya git (⌘P) · Komutlar (⌘⇧P)")}>
          <Icon name="search" size={14} />
          <span>{label}</span>
        </button>
      ) : (
        <span className="titlebar-label" data-tauri-drag-region>{label}</span>
      )}
    </div>
  );
}

const VIEW_ICONS = { files: "file", search: "search", git: "branch", claude: "claude" } as const;

export type View = "files" | "search" | "git" | "claude";

type ActivityProps = {
  view: View;
  sidebarOpen: boolean;
  gitBadge: number;
  onView: (v: View) => void;
  account: ReactNode;
  onChat: () => void;
};

export function ActivityBar({ view, sidebarOpen, gitBadge, onView, account, onChat }: ActivityProps) {
  const item = (v: View, title: string, badge = 0) => (
    <button
      className={`activity-item ${sidebarOpen && view === v ? "active" : ""}`}
      title={t(title)}
      onClick={() => onView(v)}
    >
      <Icon name={VIEW_ICONS[v]} size={v === "claude" ? 20 : 22} />
      {badge > 0 && <span className="activity-badge">{badge > 99 ? "99+" : badge}</span>}
    </button>
  );
  return (
    <div className="activity-bar">
      {item("files", "Dosyalar (⌘⇧E)")}
      {item("search", "Ara (⌘⇧F)")}
      {item("git", "Kaynak kontrolü (⌘⇧G)", gitBadge)}
      {item("claude", "Claude oturumları (⌘⇧C)")}
      <button className="activity-item" title={t("OpenRouter sohbeti (⌘⇧L)")} onClick={onChat}>
        <Icon name="chat" size={22} />
      </button>
      <div style={{ flex: 1 }} />
      {account}
    </div>
  );
}

type Toggle = { label: ReactNode; title: string; on: boolean; fn: () => void };

type StatusItem = string | { label: string; title: string; onClick: () => void };

export function StatusBar({ left, right, toggles, usage }: { left: StatusItem[]; right: string[]; toggles: Toggle[]; usage?: ReactNode }) {
  return (
    <div className="statusbar">
      <div>
        {left.map((s) =>
          typeof s === "string" ? (
            <span key={s}>{s}</span>
          ) : (
            <button key={s.title} className="status-toggle" title={t(s.title)} onClick={s.onClick}>{s.label}</button>
          ),
        )}
      </div>
      <div>
        {right.map((s) => <span key={s}>{s}</span>)}
        {usage}
        <span className="status-toggles">
          {toggles.map((tg) => (
            <button key={tg.title} className={`status-toggle ${tg.on ? "on" : ""}`} title={t(tg.title)} onClick={tg.fn}>
              {tg.label}
            </button>
          ))}
        </span>
        <NotificationBell />
      </div>
    </div>
  );
}

/** Drag handle between panes; reports incremental pixel movement. */
export function Resizer({ dir, onDrag }: { dir: "x" | "y"; onDrag: (delta: number) => void }) {
  const last = useRef(0);
  return (
    <div
      className={`resizer resizer-${dir}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        last.current = dir === "x" ? e.clientX : e.clientY;
        document.body.classList.add(`resizing-${dir}`);
      }}
      onPointerMove={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const pos = dir === "x" ? e.clientX : e.clientY;
        onDrag(pos - last.current);
        last.current = pos;
      }}
      onPointerUp={(e) => {
        e.currentTarget.releasePointerCapture(e.pointerId);
        document.body.classList.remove(`resizing-${dir}`);
      }}
    />
  );
}

/** Windows draws no title bar for Kite (decorations: false), so Kite draws the buttons */
function WindowControls() {
  const win = () => getCurrentWindow();
  return (
    <div className="win-controls">
      <button title={t("Küçült")} onClick={() => win().minimize()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" /></svg>
      </button>
      <button title={t("Büyüt")} onClick={() => win().toggleMaximize()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" /></svg>
      </button>
      <button className="win-close" title={t("Kapat")} onClick={() => win().close()}>
        <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" /></svg>
      </button>
    </div>
  );
}
