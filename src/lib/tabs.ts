import { basename } from "./api";

/**
 * "main" is the left editor group. The right column is "right", with "low" as its bottom half
 * when it is split; each exists while it holds tabs, and "low" never without "right".
 */
export type TabGroup = "main" | "right" | "low";

export type FileTab = {
  kind: "file";
  id: string;
  path: string;
  content: string;
  saved: string;
  /** New file not on disk yet; ⌘S asks where to save it */
  untitled?: boolean;
  /** Opened with a single click; replaced by the next one until edited or pinned */
  preview?: boolean;
  group?: TabGroup;
};

/** Working tree (`staged: false`), index (`staged: true`) or a commit (`rev`) */
export type DiffSource = { staged: boolean; rev?: string };
export type DiffTab = {
  kind: "diff";
  id: string;
  path: string;
  source: DiffSource;
  original: string;
  modified: string;
  group?: TabGroup;
};

export type HistoryTab = { kind: "history"; id: string; group?: TabGroup };

/** A terminal in the editor area, used for Claude sessions */
export type TerminalTab = {
  kind: "terminal";
  id: string;
  title: string;
  cwd: string;
  command?: string;
  sessionId?: string;
  group?: TabGroup;
};

/** OpenRouter chat; its messages live in chatStore */
export type ChatTab = { kind: "chat"; id: string; title: string; group?: TabGroup };

/** An image shown as a picture rather than as text */
export type ImageTab = { kind: "image"; id: string; path: string; group?: TabGroup };

export type Tab = FileTab | DiffTab | HistoryTab | TerminalTab | ChatTab | ImageTab;

export const HISTORY_TAB_ID = "git:history";

export const diffTabId = (path: string, s: DiffSource) =>
  s.rev ? `diff:${s.rev}:${path}` : `diff:${s.staged ? "index" : "work"}:${path}`;

export const isDirty = (t: Tab) => t.kind === "file" && (t.content !== t.saved || (!!t.untitled && t.content !== ""));

export const groupOf = (t: Tab): TabGroup => t.group ?? "main";

/** Puts a tab before another one, or last */
export function insertTab(tabs: Tab[], tab: Tab, beforeId?: string): Tab[] {
  const i = beforeId ? tabs.findIndex((t) => t.id === beforeId) : -1;
  return i < 0 ? [...tabs, tab] : [...tabs.slice(0, i), tab, ...tabs.slice(i)];
}

export function tabTitle(t: Tab): string {
  if (t.kind === "history") return "Git Geçmişi";
  if (t.kind === "terminal" || t.kind === "chat") return t.title;
  if (t.kind === "file" || t.kind === "image") return basename(t.path);
  const where = t.source.rev ? t.source.rev.slice(0, 7) : t.source.staged ? "Hazırlanan" : "Çalışma";
  return `${basename(t.path)} (${where})`;
}
