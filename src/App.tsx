import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { t } from "./lib/i18n";
import * as monaco from "monaco-editor";
import { ask, open, save as saveDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { inTauri, listenHere } from "./lib/events";
import { claudeCommand, focusTerminal, pruneTerminals } from "./lib/terminals";
import { findModel, hasMod, isMac, isWindows, revealLabel, toSlash } from "./lib/platform";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { accounts, api, basename, ClaudeAccount, ClaudeSession, dirname, FileChange, git, GithubAccount, relativeTo } from "./lib/api";
import { languageFor } from "./lib/monaco";
import { diffTabId, DiffSource, FileTab, groupOf, insertTab, HISTORY_TAB_ID, isDirty, Tab, TabGroup, tabTitle } from "./lib/tabs";
import { useGitStatus } from "./lib/useGitStatus";
import { useAutoFetch } from "./lib/useAutoFetch";
import { FileTree } from "./components/FileTree";
import { EditorArea, Reveal } from "./components/EditorArea";
import { Command, QuickOpen } from "./components/QuickOpen";
import { ContextMenu, MenuItem, MenuState } from "./components/ContextMenu";
import { dropAt, DROP_ATTR, DROP_EVENT, startTabDrag, TabTargets, TabZone } from "./lib/drag";
import { getSettings, updateSettings, useSettings, zoom } from "./lib/settings";
import { SearchView } from "./components/SearchView";
import { GitView } from "./components/GitView";
import { GitHistory } from "./components/GitHistory";
import { Icon } from "./lib/icons";
import { Settings } from "./components/Settings";
import { Welcome } from "./components/Welcome";
import { ChatView } from "./components/ChatView";
import { isImagePath } from "./components/ImageView";
import { pruneChats } from "./lib/chatStore";
import { PanelView, TerminalPanel, TermTab } from "./components/TerminalPanel";
import { Problem, useProblems } from "./lib/problems";
import { useAppVersion, useUpdate } from "./lib/updater";
import { formatText, parserFor } from "./lib/format";
import { pushNotice } from "./lib/notifications";
import { level, pct, resetTime, useClaudeUsage } from "./lib/usage";
import { AccountMenu } from "./components/AccountMenu";
import { ActivityBar, Resizer, StatusBar, TitleBar, View } from "./components/Chrome";
import { ClaudeSessions } from "./components/ClaudeSessions";

const RIGHT_W_KEY = "kite.rightWidth";
const LOW_SHARE_KEY = "kite.rightSplit";
const NO_TABS: Record<TabGroup, string | null> = { main: null, right: null, low: null };
/** The right column never squeezes the left side below this */
const MIN_LEFT = 320;
const MIN_RIGHT = 280;
const LAST_ROOT_KEY = "kite.lastRoot";
const RECENT_PROJECTS_KEY = "kite.recentProjects";


function recentProjects(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_PROJECTS_KEY) ?? "[]");
  } catch {
    return [];
  }
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

function storedRoot(): string | null {
  try {
    return localStorage.getItem(LAST_ROOT_KEY);
  } catch {
    return null;
  }
}

const rectOf = ({ left, top, width, height }: TabZone["rect"]) => ({ left, top, width, height });

/** What the bottom half of a column will cover once it is split */
const lowerHalf = ({ left, top, width, height }: TabZone["rect"], share: number) => {
  const h = (height - 6) * share;
  return { left, top: top + height - h, width, height: h };
};

export default function App() {
  const [root, setRoot] = useState<string | null>(null);
  const [tabs, setTabs] = useState<Tab[]>([]);
  // Each editor group has its own active tab; the focused group drives everything else
  const [active, setActive] = useState(NO_TABS);
  const [focusedGroup, setFocusedGroup] = useState<TabGroup>("main");
  const [rightW, setRightW] = useState(() => Number(localStorage.getItem(RIGHT_W_KEY)) || 560);
  const mainRef = useRef<HTMLDivElement>(null);
  const columnRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    localStorage.setItem(RIGHT_W_KEY, String(rightW));
  }, [rightW]);
  // How much of a split right column its bottom half takes
  const [lowShare, setLowShare] = useState(() => Number(localStorage.getItem(LOW_SHARE_KEY)) || 0.5);
  useEffect(() => {
    localStorage.setItem(LOW_SHARE_KEY, String(lowShare));
  }, [lowShare]);
  const activeId = active[focusedGroup] ?? active.main;
  const [cursor, setCursor] = useState<[number, number]>([1, 1]);
  const [error, setError] = useState<string | null>(null);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const [recent, setRecent] = useState<string[]>([]);
  const [quickOpen, setQuickOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuState>(null);
  const [searchFocus, setSearchFocus] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [terms, setTerms] = useState<TermTab[]>([]);
  const [panelView, setPanelView] = useState<PanelView>("terminal");
  const [panelMax, setPanelMax] = useState(false);
  const problems = useProblems();
  const [activeTerm, setActiveTerm] = useState<number | null>(null);
  const nextTermId = useRef(1);

  const [view, setView] = useState<View>("files");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [panelOpen, setPanelOpen] = useState(true);
  const [sidebarW, setSidebarW] = useState(260);
  const [panelH, setPanelH] = useState(260);
  const nextCenterTerm = useRef(1);

  const { status: gitStatus, refresh: refreshGit } = useGitStatus(root);
  const settings = useSettings();
  const fetchState = useAutoFetch(root, !!gitStatus?.remotes.length, refreshGit);
  const updater = useUpdate();
  const version = useAppVersion();
  const usage = useClaudeUsage();
  const [settingsSection, setSettingsSection] = useState<string | undefined>(undefined);

  // Errors shown in the status bar also go to the notification center
  useEffect(() => {
    if (error) pushNotice({ kind: "error", title: error });
  }, [error]);

  useEffect(() => {
    if (updater.update) pushNotice({ kind: "success", title: `Kite ${updater.update.version}`, body: t("Yeni sürüm hazır. Sağ üstteki Güncelle düğmesiyle yükle.") });
  }, [updater.update]);
  const updateInfo = updater.update
    ? { version: updater.update.version, progress: updater.progress, onInstall: () => updater.install().catch((e) => setError(String(e))) }
    : null;
  useEffect(() => {
    if (inTauri && settings.language !== "tr") invoke("set_menu_language", { language: settings.language }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Connected accounts; re-checked when the window regains focus (after a CLI login)
  const [github, setGithub] = useState<GithubAccount | null>(null);
  const [claudeAcc, setClaudeAcc] = useState<ClaudeAccount | null>(null);
  const loadAccounts = useCallback(() => {
    accounts.github().then(setGithub).catch(() => {});
    accounts.claude().then(setClaudeAcc).catch(() => {});
  }, []);
  useEffect(() => {
    loadAccounts();
    window.addEventListener("focus", loadAccounts);
    return () => window.removeEventListener("focus", loadAccounts);
  }, [loadAccounts]);

  const newTerminal = useCallback(
    (opts: { command?: string; title?: string; cwd?: string } = {}) => {
      if (!root) return;
      const id = nextTermId.current++;
      const cwd = opts.cwd ?? root;
      const title = opts.title ?? (cwd === root ? "zsh" : basename(cwd));
      setTerms((t) => [...t, { id, title, panes: [{ id: nextTermId.current++, cwd, command: opts.command }] }]);
      setPanelView("terminal");
      setActiveTerm(id);
      setPanelOpen(true);
    },
    [root],
  );

  // ⌘\ splits the active terminal: a new shell beside it, in the same folder
  const splitTerminal = () => {
    const tab = terms.find((t) => t.id === activeTerm);
    if (!tab) return newTerminal();
    const cwd = tab.panes[tab.panes.length - 1].cwd;
    setTerms((ts) => ts.map((t) => (t.id === tab.id ? { ...t, panes: [...t.panes, { id: nextTermId.current++, cwd }] } : t)));
    setPanelOpen(true);
    setPanelView("terminal");
  };

  const closePane = (tabId: number, paneId: number) => {
    const tab = terms.find((t) => t.id === tabId);
    if (!tab) return;
    if (tab.panes.length <= 1) return closeTerminal(tabId);
    setTerms((ts) => ts.map((t) => (t.id === tabId ? { ...t, panes: t.panes.filter((p) => p.id !== paneId) } : t)));
  };

  const closeTerminal = (id: number) => {
    const rest = terms.filter((t) => t.id !== id);
    setTerms(rest);
    if (rest.length === 0) setPanelOpen(false);
    if (activeTerm === id) setActiveTerm(rest[rest.length - 1]?.id ?? null);
  };

  // Bumped on every folder switch, even to the same folder, to start a fresh terminal
  const [rootSeq, setRootSeq] = useState(0);

  const switchRoot = useCallback((raw: string) => {
    const dir = toSlash(raw);
    monaco.editor.getModels().forEach((m) => m.dispose());
    setTabs([]);
    setActive(NO_TABS);
    setFocusedGroup("main");
    setTerms([]);
    setActiveTerm(null);
    setRecent([]);
    setRoot(dir);
    setRootSeq((s) => s + 1);
    try {
      localStorage.setItem(LAST_ROOT_KEY, dir);
      localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify([dir, ...recentProjects().filter((p) => p !== dir)].slice(0, 10)));
    } catch {}
    api.watchRoot(dir).catch(() => {});
  }, []);

  // Open the folder passed on the command line, or the last one used
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.has("blank")) return;
    // A window opened by `kite <dir>` while Kite was already running
    const fromLaunch = params.get("dir");
    if (fromLaunch) return switchRoot(fromLaunch);
    api.initialDir().then((dir) => {
      const d = dir ?? storedRoot();
      if (d) switchRoot(d);
    });
  }, [switchRoot]);

  // Every project starts with one terminal in its folder
  useEffect(() => {
    if (rootSeq > 0) newTerminal();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rootSeq]);

  const openFolder = useCallback(async () => {
    const dir = await open({ directory: true, multiple: false });
    if (typeof dir === "string") switchRoot(toSlash(dir));
  }, [switchRoot]);

  const activeTab = tabs.find((t) => t.id === activeId);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const hasRight = tabs.some((t) => groupOf(t) !== "main");
  const hasLow = tabs.some((t) => groupOf(t) === "low");

  // When the top half of the right column empties, the bottom half becomes the column
  useLayoutEffect(() => {
    if (!hasLow || tabs.some((t) => groupOf(t) === "right")) return;
    setTabs((ts) => ts.map((t) => (groupOf(t) === "low" ? { ...t, group: "right" } : t)));
    setActive((a) => ({ ...a, right: a.low, low: null }));
    setFocusedGroup((g) => (g === "low" ? "right" : g));
  }, [tabs, hasLow]);
  const [rightHidden, setRightHidden] = useState(false);
  const showRight = hasRight && !rightHidden;

  /** Shows a tab in its group and focuses that group */
  const setActiveId = (id: string | null, group?: TabGroup) => {
    const tab = id ? tabsRef.current.find((t) => t.id === id) : undefined;
    const g = group ?? (tab ? groupOf(tab) : "main");
    setActive((a) => ({ ...a, [g]: id }));
    if (!id) return;
    setFocusedGroup(g);
    // Never open something where it can't be seen
    if (g !== "main") setRightHidden(false);
    if (g === "main" || getSettings().panelFullWidth) setPanelMax(false);
    // Picking the session that is already showing should put the cursor in it too
    if (tab?.kind === "terminal") requestAnimationFrame(() => focusTerminal(id));
  };

  /** The group to focus once `rest` is what is open: an emptied half hands over to the other one */
  const focusAfter = (g: TabGroup, rest: Tab[]): TabGroup => {
    if (g === "main" || rest.some((t) => groupOf(t) === g)) return g;
    const other = g === "right" ? "low" : "right";
    return rest.some((t) => groupOf(t) === other) ? other : "main";
  };

  /** After tabs were removed, point each group at a tab it still has */
  const fixActive = (rest: Tab[]) => {
    const pick = (g: TabGroup) =>
      rest.some((t) => t.id === active[g]) ? active[g] : rest.filter((t) => groupOf(t) === g).pop()?.id ?? null;
    setActive({ main: pick("main"), right: pick("right"), low: pick("low") });
    setFocusedGroup((g) => focusAfter(g, rest));
  };

  // Close editor-area terminals and chats whose tab is gone
  useEffect(() => {
    pruneTerminals(new Set(tabs.filter((t) => t.kind === "terminal").map((t) => t.id)));
    pruneChats(new Set(tabs.filter((t) => t.kind === "chat").map((t) => t.id)));
  }, [tabs]);

  const moveTab = (id: string, group: TabGroup, beforeId?: string) => {
    // A drag or an open menu can outlive the render it started in
    const tabs = tabsRef.current;
    const tab = tabs.find((t) => t.id === id);
    if (!tab) return;
    if (beforeId === id) return setActiveId(id);
    const rest = insertTab(tabs.filter((t) => t.id !== id), { ...tab, group }, beforeId);
    setTabs(rest);
    const from = groupOf(tab);
    if (from !== group) {
      const left = rest.filter((t) => groupOf(t) === from);
      setActive((a) => (a[from] === id ? { ...a, [from]: left[left.length - 1]?.id ?? null } : a));
    }
    setActiveId(id, group);
  };

  /**
   * Where a dragged tab, or a file from the tree (`from` is null), would land. The right side has three answers: near the top it
   * only takes the editor's height and leaves the bottom panel alone, lower down it is a full column, and the lowest part of a
   * column that is already there splits it in two.
   */
  const tabZoneAt = (from: TabGroup | null, place: (group: TabGroup) => void, x: number, y: number): TabZone | null => {
    const main = mainRef.current?.getBoundingClientRect();
    if (!main || x < main.left || x > main.right || y < main.top || y > main.bottom) return null;
    const box = (sel: string) => {
      const el = document.querySelector<HTMLElement>(sel);
      return el?.offsetParent ? el.getBoundingClientRect() : null;
    };
    const panel = box(".main-panel");
    const panelTop = panel ? panel.top - 6 : main.bottom;
    const column = box(".right-group");
    const width = column?.width ?? clamp(rightW, MIN_RIGHT, Math.max(MIN_RIGHT, main.width - MIN_LEFT));
    const inColumn = tabsRef.current.filter((o) => groupOf(o) !== "main");
    // The column, or a half of it, goes away with its last tab
    const alone = !!from && from !== "main" && inColumn.filter((o) => groupOf(o) === from).length === 1;
    // Files mostly open in the center, so a new column takes a narrower edge for them
    const edge = Math.min(width, main.width * (from ? 0.4 : 0.2));
    const outline = (left: number, w: number, bottom: number) => ({ left, top: main.top, width: w, height: bottom - main.top });

    if (x >= (column?.left ?? main.right - edge)) {
      const resizable = !!panel && !panelMax;
      const low = box(".right-low");
      // A short column grows from its middle, or from the divider when it is split; its top and bottom keep the height
      const grows = !!column && (y > panelTop || Math.abs(y - (low?.top ?? column.top + column.height / 2)) < column.height * (low ? 0.1 : 0.15));
      const top = y < main.top + main.height * (column ? 0.25 : 0.35);
      // Whether the column leaves the bottom panel its full width
      const short = resizable && (column && settings.panelFullWidth ? !grows : top);
      const newHeight = resizable && short !== settings.panelFullWidth;
      if (column && !newHeight && y <= column.bottom) {
        const at = low ? low.top : column.top + column.height * 0.65;
        const target: TabGroup = y >= at ? "low" : "right";
        if (low || target === "low") {
          if (target === from || (alone && !low)) return null;
          // Emptying one half gives the other one the whole column
          const box = alone ? column : target === "right" ? { ...rectOf(column), height: low!.top - 6 - column.top } : (low ?? lowerHalf(column, lowShare));
          return { key: target, rect: rectOf(box), drop: () => place(target) };
        }
      }
      if (from && from !== "main" && !newHeight) return null;
      return {
        key: short ? "right-top" : "right-full",
        rect: outline(main.right - width, width, short ? panelTop : main.bottom),
        drop: () => {
          if (resizable) updateSettings({ panelFullWidth: short });
          if (!from || from === "main") place("right");
        },
      };
    }
    if (from === "main" || y > panelTop) return null;
    return {
      key: "main",
      rect: outline(main.left, (!column || (alone && inColumn.length === 1) ? main.right : column.left - 6) - main.left, panelTop),
      drop: () => place("main"),
    };
  };
  const dragTab = (e: React.PointerEvent, tab: Tab) =>
    startTabDrag(e, tabTitle(tab), {
      zoneAt: (x, y) => tabZoneAt(groupOf(tab), (group) => moveTab(tab.id, group), x, y),
      onStrip: (group, before) => moveTab(tab.id, group as TabGroup, before),
    });

  /** Where a file dragged out of the tree can open */
  const fileTargets = (path: string): TabTargets => {
    const open = (group: TabGroup, before?: string) => openFile(path, false, false, { group, before });
    return {
      zoneAt: (x, y) => tabZoneAt(null, open, x, y),
      onStrip: (group, before) => open(group as TabGroup, before),
    };
  };

  const untitledSeq = useRef(1);
  const newFile = (group: TabGroup = "main") => {
    const path = `/__untitled__/Adsız-${untitledSeq.current++}`;
    addOrFocusTab({ kind: "file", id: path, path, content: "", saved: "", untitled: true, group });
  };
  const activeFile = activeTab?.kind === "file" ? activeTab : null;

  // Most recently focused files first, for the empty ⌘P list
  useEffect(() => {
    const p = activeFile?.path;
    if (p) setRecent((r) => [p, ...r.filter((x) => x !== p)].slice(0, 20));
  }, [activeFile?.path]);

  const addOrFocusTab = (tab: Tab) => {
    // An open tab keeps the group it was moved to, even when its content is reloaded
    const open = tabsRef.current.find((t) => t.id === tab.id);
    const group = groupOf(open ?? tab);
    setTabs((ts) => (ts.some((t) => t.id === tab.id) ? ts.map((t) => (t.id === tab.id ? { ...tab, group: t.group } : t)) : [...ts, tab]));
    setActiveId(tab.id, group);
  };

  /** Opens a file tab; a preview (single click) reuses the current preview tab. `at` is where it was dropped. */
  const openFile = async (path: string, preview = false, asText = false, at?: { group: TabGroup; before?: string }): Promise<boolean> => {
    if (at) {
      const id = isImagePath(path) && !tabsRef.current.some((t) => t.id === path) ? `image:${path}` : path;
      if (tabsRef.current.some((t) => t.id === id)) {
        moveTab(id, at.group, at.before);
        pinTab(id);
        return true;
      }
      if (id !== path) {
        setTabs((ts) => insertTab(ts, { kind: "image", id, path, group: at.group }, at.before));
        setActiveId(id, at.group);
        return true;
      }
    }
    // Images get a picture tab; an SVG can still be opened as text from there
    if (isImagePath(path) && !asText) {
      addOrFocusTab({ kind: "image", id: `image:${path}`, path });
      return true;
    }
    if (tabs.some((t) => t.id === path)) {
      if (!preview) pinTab(path);
      setActiveId(path);
      return true;
    }
    try {
      const content = await api.readFile(path);
      setTabs((ts) => {
        if (ts.some((t) => t.id === path)) return ts;
        const tab: FileTab = { kind: "file", id: path, path, content, saved: content, preview, group: at?.group };
        if (at) return insertTab(ts, tab, at.before);
        const old = preview ? ts.find((t) => t.kind === "file" && t.preview && !isDirty(t) && groupOf(t) === "main") : undefined;
        if (!old) return [...ts, tab];
        if (old.kind === "file") findModel(old.path)?.dispose();
        return ts.map((t) => (t === old ? tab : t));
      });
      setActiveId(path, at?.group ?? "main");
      setError(null);
      return true;
    } catch (e) {
      setError(`${basename(path)}: ${e}`);
      return false;
    }
  };

  const pinTab = (id: string) =>
    setTabs((ts) => ts.map((t) => (t.id === id && t.kind === "file" && t.preview ? { ...t, preview: false } : t)));

  const openMatch = async (path: string, line: number, start: number, end: number) => {
    if (await openFile(path, true)) setReveal({ path, line, start, end, nonce: Date.now() });
  };

  const loadDiff = async (path: string, source: DiffSource) => {
    if (!root) return;
    try {
      const v = await git.fileVersions(root, path, source.staged, source.rev);
      addOrFocusTab({ kind: "diff", id: diffTabId(path, source), path, source, ...v });
    } catch (e) {
      setError(`Diff açılamadı: ${e}`);
    }
  };

  const openDiff = (change: FileChange, rev?: string) => loadDiff(change.path, { staged: change.staged, rev });

  // Working-tree and index diffs go stale as files change; reload them when focused
  useEffect(() => {
    if (activeTab?.kind === "diff" && !activeTab.source.rev) loadDiff(activeTab.path, activeTab.source);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  /** New tabs for the right column go to the half that is in use */
  const columnGroup = (): TabGroup => (focusedGroup === "low" ? "low" : "right");

  // By default Claude sessions open in the right column, beside the code they change
  const openClaude = (session?: ClaudeSession, group?: TabGroup) => {
    if (!root) return;
    const existing = session && tabs.find((t) => t.kind === "terminal" && t.sessionId === session.id);
    if (existing) {
      setActiveId(existing.id);
      return;
    }
    addOrFocusTab({
      kind: "terminal",
      id: `term:${nextCenterTerm.current++}`,
      title: session ? (session.title.length > 32 ? `${session.title.slice(0, 32)}…` : session.title) : "Yeni Claude oturumu",
      cwd: session?.cwd ?? root,
      command: claudeCommand(session?.id),
      sessionId: session?.id,
      group: group ?? (getSettings().claudePlace === "main" ? "main" : columnGroup()),
    });
  };

  const openSessionIds = useMemo(
    () => new Set(tabs.flatMap((t) => (t.kind === "terminal" && t.sessionId ? [t.sessionId] : []))),
    [tabs],
  );

  // Sign-in runs the official CLIs in a terminal; Kite never sees the tokens
  const connectGithub = () =>
    newTerminal({ command: "gh auth login --web --git-protocol https && gh auth setup-git", title: "GitHub girişi" });
  const connectClaude = () => newTerminal({ command: "claude /login", title: "Claude girişi" });

  // OpenRouter chats open beside the code, in the right group
  const chatSeq = useRef(1);
  const openChat = (group: TabGroup = columnGroup()) => {
    const id = `chat:${chatSeq.current++}`;
    setTabs((ts) => [...ts, { kind: "chat", id, title: "OpenRouter", group }]);
    setActiveId(id, group);
  };

  const showHistory = () => addOrFocusTab({ kind: "history", id: HISTORY_TAB_ID });

  // Files reverted by git: reload their tabs unless they hold unsaved edits
  const reloadFiles = async (paths: string[]) => {
    for (const p of paths) {
      const tab = tabs.find((t): t is FileTab => t.kind === "file" && t.path === p);
      if (!tab || isDirty(tab)) continue;
      const content = await api.readFile(p).catch(() => null);
      if (content === null) continue;
      findModel(p)?.setValue(content);
      setTabs((ts) => ts.map((t) => (t.id === p ? { ...t, content, saved: content } : t)));
    }
  };

  // Keep tabs pointing at files that were renamed or moved to the trash
  const onRenamed = (from: string, to: string) => {
    const moved = (p: string) => (p === from ? to : p.startsWith(from + "/") ? to + p.slice(from.length) : null);
    setTabs((ts) =>
      ts.map((t) => {
        if (t.kind !== "file" && t.kind !== "image") return t;
        const np = moved(t.path);
        if (!np) return t;
        if (t.kind === "image") return { ...t, id: `image:${np}`, path: np };
        findModel(t.path)?.dispose();
        return { ...t, id: np, path: np };
      }),
    );
    const movedId = (id: string | null) => {
      if (!id?.startsWith("image:")) return id && moved(id);
      const np = moved(id.slice("image:".length));
      return np && `image:${np}`;
    };
    setActive((a) => ({
      main: movedId(a.main) ?? a.main,
      right: movedId(a.right) ?? a.right,
      low: movedId(a.low) ?? a.low,
    }));
    setRecent((r) => r.map((p) => moved(p) ?? p));
  };

  const onDeleted = (path: string) => {
    const tabs = tabsRef.current;
    const gone = (p: string) => p === path || p.startsWith(path + "/");
    tabs.filter((t) => t.kind === "file" && gone(t.path)).forEach((t) => {
      if (t.kind === "file") findModel(t.path)?.dispose();
    });
    const rest = tabs.filter((t) => !((t.kind === "file" || t.kind === "image") && gone(t.path)));
    setTabs(rest);
    fixActive(rest);
  };

  // "Claude oturumuna ekle": the focused Claude tab, the one showing, the newest, or a new session
  const sendToClaude = (paths: string[]) => {
    const claudeTabs = tabs.filter((t) => t.kind === "terminal" && t.command?.startsWith("claude"));
    const tab =
      claudeTabs.find((t) => t.id === activeId) ??
      claudeTabs.find((t) => Object.values(active).includes(t.id)) ??
      claudeTabs[claudeTabs.length - 1];
    if (!tab) {
      openClaude();
      setError("Yeni Claude oturumu açıldı; hazır olunca dosyayı tekrar ekleyebilirsin.");
      return;
    }
    setActiveId(tab.id);
    document
      .querySelector(`.center-terminal[data-tab-id="${tab.id}"] [${DROP_ATTR}]`)
      ?.dispatchEvent(new CustomEvent(DROP_EVENT, { detail: paths }));
  };

  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, items });
  };

  const closeTabs = (ids: string[]) => {
    const tabs = tabsRef.current;
    const closing = tabs.filter((t) => ids.includes(t.id));
    // Unsaved files stay open; everything else closes
    const toClose = closing.filter((t) => !isDirty(t)).map((t) => t.id);
    closing.forEach((t) => {
      if (t.kind === "file" && toClose.includes(t.id)) findModel(t.path)?.dispose();
    });
    const rest = tabs.filter((t) => !toClose.includes(t.id));
    setTabs(rest);
    fixActive(rest);
    if (toClose.length < ids.length) setError("Kaydedilmemiş dosyalar açık bırakıldı");
  };

  const tabMenu = (e: React.MouseEvent, tab: Tab): void => {
    // "Others" and "to the right" mean this strip, not the Claude sessions in the other column
    const strip = tabs.filter((t) => groupOf(t) === groupOf(tab));
    const idx = strip.findIndex((t) => t.id === tab.id);
    const path = tab.kind === "file" || tab.kind === "diff" ? tab.path : tab.kind === "terminal" ? tab.cwd : null;
    openMenu(e, [
      { label: "Kapat", shortcut: "⌘W", onClick: () => closeTab(tab.id) },
      { label: "Diğerlerini kapat", onClick: () => closeTabs(strip.filter((t) => t.id !== tab.id).map((t) => t.id)) },
      { label: "Sağdakileri kapat", onClick: () => closeTabs(strip.slice(idx + 1).map((t) => t.id)) },
      { label: "Kaydedilenleri kapat", onClick: () => closeTabs(strip.filter((t) => !isDirty(t)).map((t) => t.id)) },
      { label: "Tümünü kapat", onClick: () => closeTabs(strip.map((t) => t.id)) },
      "separator",
      groupOf(tab) === "main"
        ? { label: "Sağ panele taşı", onClick: () => moveTab(tab.id, "right") }
        : { label: "Sol panele taşı", onClick: () => moveTab(tab.id, "main") },
      ...(groupOf(tab) === "low"
        ? ([{ label: "Üst yarıya taşı", onClick: () => moveTab(tab.id, "right") }] as MenuItem[])
        : groupOf(tab) === "right" && (hasLow || strip.length > 1)
          ? ([{ label: "Alt yarıya taşı", onClick: () => moveTab(tab.id, "low") }] as MenuItem[])
          : []),
      ...(tab.kind === "file" ? ([{ label: "Farklı kaydet…", onClick: () => saveAs(tab) }] as MenuItem[]) : []),
      "separator",
      ...(path
        ? ([
            { label: "Yolu kopyala", onClick: () => navigator.clipboard.writeText(path) },
            { label: "Göreli yolu kopyala", onClick: () => navigator.clipboard.writeText(relativeTo(root ?? "", path)) },
            { label: revealLabel, onClick: () => api.revealInFinder(path) },
          ] as MenuItem[])
        : []),
      ...(tab.kind === "file"
        ? ([{ label: "Claude oturumuna ekle", onClick: () => sendToClaude([tab.path]) }] as MenuItem[])
        : []),
    ]);
  };

  const reloadRef = useRef(reloadFiles);
  reloadRef.current = reloadFiles;

  const showView = (v: View) => {
    setView(v);
    setSidebarOpen(true);
    if (v === "search") setSearchFocus((n) => n + 1);
  };

  const closeTab = async (id: string) => {
    const tab = tabsRef.current.find((t) => t.id === id);
    if (!tab) return;
    if (isDirty(tab)) {
      const ok = await ask(`${tabTitle(tab)} kaydedilmemiş değişiklikler içeriyor. Yine de kapatılsın mı?`, {
        title: "Kite",
        kind: "warning",
        okLabel: "Kapat",
        cancelLabel: "Vazgeç",
      });
      if (!ok) return;
    }
    // Read again: other tabs may have closed or moved while the question was open
    const tabs = tabsRef.current;
    const now = tabs.find((t) => t.id === id);
    if (!now) return;
    if (tab.kind === "file") findModel(tab.path)?.dispose();
    const g = groupOf(now);
    const inGroup = tabs.filter((t) => groupOf(t) === g);
    const idx = inGroup.findIndex((t) => t.id === id);
    const rest = tabs.filter((t) => t.id !== id);
    const restInGroup = rest.filter((t) => groupOf(t) === g);
    setTabs(rest);
    // The neighbour takes over, like closing a tab in VS Code
    const next = restInGroup[Math.min(idx, restInGroup.length - 1)]?.id ?? null;
    setActive((a) => (a[g] === id ? { ...a, [g]: next } : a));
    setFocusedGroup((f) => focusAfter(f, rest));
  };

  // A terminal can outlive the render that opened it, so its exit always closes through the latest one
  const closeTabRef = useRef(closeTab);
  closeTabRef.current = closeTab;

  // Writes a tab to a path picked in the save panel and turns it into a regular file tab
  const saveAs = async (tab: FileTab) => {
    const target = await saveDialog({
      title: "Farklı kaydet",
      defaultPath: `${root ?? ""}/${basename(tab.path)}`,
    });
    if (!target) return;
    const saveTo = toSlash(target);
    try {
      await api.writeFile(saveTo, tab.content);
    } catch (e) {
      setError(`Kaydedilemedi: ${e}`);
      return;
    }
    findModel(tab.path)?.dispose();
    const group = groupOf(tabsRef.current.find((t) => t.id === tab.id) ?? tab);
    const saved: FileTab = { kind: "file", id: saveTo, path: saveTo, content: tab.content, saved: tab.content, group };
    setTabs((ts) => [...ts.filter((t) => t.id !== saveTo).map((t) => (t.id === tab.id ? saved : t))]);
    setActiveId(saveTo, group);
    refreshGit();
  };

  /** Prettier on a file, as one undoable edit; returns the new text */
  const formatFile = async (file: FileTab): Promise<string | null> => {
    if (!root) return null;
    const model = findModel(file.path);
    try {
      const formatted = await formatText(file.path, model?.getValue() ?? file.content, root);
      if (formatted === null) {
        setError(t("Bu dosya türü biçimlendirilemiyor"));
        return null;
      }
      if (model && formatted !== model.getValue()) {
        model.pushEditOperations([], [{ range: model.getFullModelRange(), text: formatted }], () => null);
      }
      return formatted;
    } catch (e) {
      setError(`${t("Biçimlendirilemedi")}: ${String(e).split("\n")[0]}`);
      return null;
    }
  };

  const formatActive = async () => (activeFile ? formatFile(activeFile) : null);

  const saveFile = async (file: FileTab) => {
    const { path } = file;
    let { content } = file;
    if (getSettings().formatOnSave && parserFor(path)) content = (await formatFile(file)) ?? content;
    try {
      await api.writeFile(path, content);
      setTabs((ts) =>
        ts.map((t) => (t.id === path && t.kind === "file" ? { ...t, saved: content, content: t.content === file.content ? content : t.content } : t)),
      );
      setError(null);
      refreshGit();
    } catch (e) {
      setError(`Kaydedilemedi: ${e}`);
    }
  };

  // ⌘S while Claude has the focus saves the file beside it
  const save = async () => {
    const main = tabs.find((t) => t.id === active.main);
    const file = activeFile ?? (main?.kind === "file" ? main : null);
    if (file) await (file.untitled ? saveAs(file) : saveFile(file));
  };

  // Optional auto-save, one second after typing stops, wherever the focus went meanwhile
  useEffect(() => {
    if (!settings.autoSave) return;
    const dirty = tabs.filter((t): t is FileTab => t.kind === "file" && !t.untitled && isDirty(t));
    if (!dirty.length) return;
    const timer = setTimeout(() => dirty.forEach(saveFile), 1000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabs, settings.autoSave]);

  // External changes (git checkout, Claude edits) reload open tabs without unsaved edits
  useEffect(() => {
    const unlisten = listenHere<string[]>("fs-changed", (e) => {
      const changed = new Set(e.payload);
      const open = tabsRef.current.filter((t) => t.kind === "file" && changed.has(t.path)).map((t) => (t as FileTab).path);
      if (open.length) reloadRef.current(open);
      if (e.payload.some((p) => !p.includes("/node_modules/"))) refreshGit();
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, [refreshGit]);

  // Finder drops land on whatever terminal is under the pointer
  useEffect(() => {
    if (!inTauri) return;
    const unlisten = getCurrentWebview().onDragDropEvent((e) => {
      if (e.payload.type !== "drop") return;
      const ratio = window.devicePixelRatio || 1;
      dropAt(e.payload.position.x / ratio, e.payload.position.y / ratio, e.payload.paths);
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  // Closing the window with unsaved files asks first
  useEffect(() => {
    if (!inTauri) return;
    const unlisten = getCurrentWindow().onCloseRequested(async (e) => {
      const dirty = tabsRef.current.filter(isDirty);
      if (!dirty.length) return;
      const ok = await ask(`${dirty.length} dosyada kaydedilmemiş değişiklik var. Yine de kapatılsın mı?`, {
        title: "Kite",
        kind: "warning",
        okLabel: "Kaydetmeden kapat",
        cancelLabel: "Vazgeç",
      });
      if (!ok) e.preventDefault();
    });
    return () => {
      unlisten.then((f) => f());
    };
  }, []);

  const togglePanel = useCallback(() => {
    if (!panelOpen && terms.length === 0 && panelView === "terminal") newTerminal();
    else setPanelOpen((p) => !p);
  }, [panelOpen, terms.length, newTerminal]);

  // One action table for both the menu bar and keyboard shortcuts
  const actions: Record<string, () => void> = {
    settings: () => setSettingsOpen(true),
    open_folder: openFolder,
    new_file: () => newFile(),
    save_as: () => activeFile && saveAs(activeFile),
    new_window: () => invoke("open_window"),
    quick_open: () => root && setQuickOpen(""),
    command_palette: () => root && setQuickOpen(">"),
    goto_line: () => root && activeFile && setQuickOpen(":"),
    format: () => formatActive(),
    zoom_in: () => zoom(1),
    zoom_out: () => zoom(-1),
    zoom_reset: () => zoom("reset"),
    save: () => save(),
    close_tab: () => activeId && closeTab(activeId),
    view_files: () => root && showView("files"),
    view_search: () => root && showView("search"),
    view_git: () => root && showView("git"),
    view_claude: () => root && showView("claude"),
    new_claude: () => openClaude(),
    new_chat: () => openChat(),
    toggle_sidebar: () => setSidebarOpen((s) => !s),
    toggle_terminal: togglePanel,
    new_terminal: () => newTerminal(),
    split_terminal: splitTerminal,
    show_problems: () => {
      setPanelView("problems");
      setPanelOpen(true);
    },
  };
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  // A shortcut may arrive both as a keydown and as a menu event; run it once
  const lastRun = useRef<{ id: string; at: number }>({ id: "", at: 0 });
  const runAction = (id: string) => {
    const now = performance.now();
    if (lastRun.current.id === id && now - lastRun.current.at < 300) return;
    lastRun.current = { id, at: now };
    actionsRef.current[id]?.();
  };

  useEffect(() => {
    const keys: Record<string, string> = {
      ",": "settings", n: "new_file", o: "open_folder", p: "quick_open", s: "save", w: "close_tab", g: "goto_line",
      "=": "zoom_in", "+": "zoom_in", "-": "zoom_out", "0": "zoom_reset",
      b: "toggle_sidebar", j: "toggle_terminal", t: "new_terminal", l: "new_claude", "\\": "split_terminal",
    };
    const shiftKeys: Record<string, string> = {
      e: "view_files", f: "view_search", g: "view_git", c: "view_claude", p: "command_palette", s: "save_as", m: "show_problems", l: "new_chat",
    };
    // Capture phase so shortcuts win over Monaco and xterm
    const onKey = (e: KeyboardEvent) => {
      // ⌥⇧F / Alt+Shift+F formats, like VS Code (code, not key: Option changes the letter)
      if (e.altKey && e.shiftKey && !e.metaKey && !e.ctrlKey && e.code === "KeyF") {
        e.preventDefault();
        e.stopPropagation();
        return runAction("format");
      }
      if (!hasMod(e) || e.altKey || (isMac && e.ctrlKey)) return;
      // On Windows, Ctrl+letter belongs to the shell inside a terminal unless Shift is held
      if (!isMac && !e.shiftKey && (e.target as HTMLElement).closest?.(".xterm") && !"pj`".includes(e.key.toLowerCase())) return;
      const id = (e.shiftKey ? shiftKeys : keys)[e.key.toLowerCase()];
      if (!id) return;
      e.preventDefault();
      e.stopPropagation();
      runAction(id);
    };
    window.addEventListener("keydown", onKey, true);
    const unlisten = listenHere<string>("menu", (e) => runAction(e.payload));
    return () => {
      window.removeEventListener("keydown", onKey, true);
      unlisten.then((f) => f());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commands: Command[] = [
    { id: "new_claude", label: "Claude: Yeni oturum", shortcut: "⌘L", run: () => runAction("new_claude") },
    { id: "new_chat", label: "OpenRouter: Yeni sohbet", shortcut: "⌘⇧L", run: () => openChat() },
    { id: "view_claude", label: "Claude: Oturumları göster", shortcut: "⌘⇧C", run: () => runAction("view_claude") },
    { id: "quick_open", label: "Dosyaya git", shortcut: "⌘P", run: () => setTimeout(() => setQuickOpen(""), 0) },
    { id: "goto_line", label: "Satıra git", shortcut: "⌘G", run: () => setTimeout(() => setQuickOpen(":"), 0) },
    { id: "new_file", label: "Dosya: Yeni dosya", shortcut: "⌘N", run: () => newFile() },
    { id: "save", label: "Dosya: Kaydet", shortcut: "⌘S", run: () => runAction("save") },
    { id: "format", label: "Dosyayı biçimlendir (Prettier)", shortcut: "⌥⇧F", run: () => runAction("format") },
    { id: "save_as", label: "Dosya: Farklı kaydet", shortcut: "⌘⇧S", run: () => runAction("save_as") },
    { id: "new_window", label: "Yeni pencere", shortcut: "⌘⇧N", run: () => invoke("open_window") },
    { id: "close_tab", label: "Sekmeyi kapat", shortcut: "⌘W", run: () => runAction("close_tab") },
    { id: "close_all", label: "Tüm sekmeleri kapat", run: () => closeTabs(tabs.map((t) => t.id)) },
    { id: "open_folder", label: "Klasör aç", shortcut: "⌘O", run: () => runAction("open_folder") },
    { id: "view_files", label: "Görünüm: Gezgin", shortcut: "⌘⇧E", run: () => runAction("view_files") },
    { id: "view_search", label: "Görünüm: Projede ara", shortcut: "⌘⇧F", run: () => runAction("view_search") },
    { id: "view_git", label: "Görünüm: Kaynak kontrolü", shortcut: "⌘⇧G", run: () => runAction("view_git") },
    { id: "git_history", label: "Git: Geçmişi göster", run: showHistory },
    { id: "git_refresh", label: "Git: Durumu yenile", run: () => refreshGit() },
    { id: "toggle_sidebar", label: "Görünüm: Kenar çubuğunu aç/kapat", shortcut: "⌘B", run: () => runAction("toggle_sidebar") },
    { id: "toggle_terminal", label: "Terminal: Aç/kapat", shortcut: "⌘J", run: () => runAction("toggle_terminal") },
    { id: "new_terminal", label: "Terminal: Yeni terminal", shortcut: "⌘T", run: () => runAction("new_terminal") },
    { id: "split_terminal", label: "Terminal: Böl", shortcut: "⌘\\", run: () => runAction("split_terminal") },
    { id: "show_problems", label: "Görünüm: Sorunlar", shortcut: "⌘⇧M", run: () => runAction("show_problems") },
    { id: "zoom_in", label: "Yazıyı büyüt", shortcut: "⌘+", run: () => zoom(1) },
    { id: "zoom_out", label: "Yazıyı küçült", shortcut: "⌘-", run: () => zoom(-1) },
    { id: "zoom_reset", label: "Yazı boyutunu sıfırla", shortcut: "⌘0", run: () => zoom("reset") },
    { id: "settings", label: "Ayarlar", shortcut: "⌘,", run: () => setSettingsOpen(true) },
    {
      id: "check_update",
      label: "Güncellemeleri denetle",
      run: () =>
        updater.checkNow().then((r) =>
          pushNotice(
            r === "available"
              ? { kind: "success", title: t("Yeni sürüm var: sağ üstteki Güncelle düğmesini kullan") }
              : r === "latest"
                ? { kind: "info", title: `${t("En güncel sürümü kullanıyorsun")} (${version ?? "?"})` }
                : { kind: "error", title: t("Denetlenemedi, internet bağlantını kontrol et") },
          ),
        ),
    },
    ...(activeFile
      ? [
          { id: "reveal", label: isWindows ? "Aktif dosyayı Gezgin'de göster" : "Aktif dosyayı Finder'da göster", run: () => api.revealInFinder(activeFile.path) },
          { id: "copy_path", label: "Aktif dosyanın yolunu kopyala", run: () => navigator.clipboard.writeText(activeFile.path) },
          { id: "send_claude", label: "Aktif dosyayı Claude oturumuna ekle", run: () => sendToClaude([activeFile.path]) },
        ]
      : []),
    ...recentProjects()
      .filter((p) => p !== root)
      .map((p) => ({ id: `project:${p}`, label: `Proje aç: ${basename(p)}  ·  ${p.replace(/^\/Users\/[^/]+/, "~")}`, run: () => switchRoot(p) })),
  ];

  const editorHandlers = {
    onClose: closeTab,
    // Editing a preview tab pins it
    onChange: (path: string, content: string) =>
      setTabs((ts) => ts.map((t) => (t.id === path && t.kind === "file" ? { ...t, content, preview: false } : t))),
    onPin: pinTab,
    gitKey: `${gitStatus?.branch}|${gitStatus?.ahead}|${gitStatus?.changes.map((c) => c.rel + c.status).join(",")}`,
    onCursor: (l: number, c: number) => setCursor([l, c]),
    onDragTab: dragTab,
    // The + of a tab strip opens another of what is showing there, in the same strip
    onNew: (kind: Tab["kind"], group: TabGroup) =>
      kind === "terminal" ? openClaude(undefined, group) : kind === "chat" ? openChat(group) : newFile(group),
    onTerminalExit: (id: string) => closeTabRef.current(id),
    reveal,
    renderHistory: () => (root ? <GitHistory root={root} upstream={gitStatus?.upstream} refreshKey={gitStatus?.refsKey} onOpenDiff={openDiff} /> : null),
    onOpenAsText: (path: string) => openFile(path, false, true),
    renderChat: (id: string) =>
      root ? (
        <ChatView
          id={id}
          root={root}
          activeFile={tabs.find((t): t is FileTab => t.kind === "file" && t.id === active.main && !t.untitled)?.path ?? null}
          onOpenFile={(p) => openFile(p)}
        />
      ) : null,
    root: root ?? "",
    onTabMenu: tabMenu,
  };

  // Git status letters for the file tree, plus every folder that contains a change
  const decorations = useMemo(() => {
    const files = new Map<string, string>();
    const dirs = new Set<string>();
    for (const c of gitStatus?.changes ?? []) {
      if (!files.has(c.path) || !c.staged) files.set(c.path, c.status);
      for (let d = c.path; (d = d.slice(0, d.lastIndexOf("/"))) && d.length > 1; ) dirs.add(d);
    }
    return { files, dirs };
  }, [gitStatus]);

  // Window title for Mission Control and the Window menu
  useEffect(() => {
    if (!inTauri) return;
    getCurrentWindow().setTitle(root ? `${basename(root)} · Kite` : "Kite").catch(() => {});
  }, [root]);

  if (!root) {
    return (
      <div className="app">
        <TitleBar label="Kite" update={updateInfo} />
        <Welcome recent={recentProjects()} version={version} onOpenFolder={openFolder} onOpenRecent={switchRoot} />
        {settingsOpen && (
        <Settings
          version={version}
          onCheckUpdate={updater.checkNow}
          initialSection={settingsSection}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsSection(undefined);
          }}
          github={github}
          claude={claudeAcc}
          onConnectGithub={() => {
            setSettingsOpen(false);
            connectGithub();
          }}
          onConnectClaude={() => {
            setSettingsOpen(false);
            connectClaude();
          }}
          onRefreshAccounts={loadAccounts}
        />
      )}
      </div>
    );
  }

  const resizeRight = (d: number) => {
    const max = Math.max(MIN_RIGHT, (mainRef.current?.clientWidth ?? 1200) - MIN_LEFT);
    setRightW((w) => clamp(Math.min(w, max) - d, MIN_RIGHT, max));
  };
  const rightStyle = { width: rightW, minWidth: MIN_RIGHT, maxWidth: `max(${MIN_RIGHT}px, calc(100% - ${MIN_LEFT}px))` };
  const rightArea = (group: TabGroup) => (
    <EditorArea
      group={group}
      tabs={tabs.filter((t) => groupOf(t) === group)}
      activeId={active[group]}
      current={focusedGroup === group}
      focused={focusedGroup === group}
      onFocus={() => setFocusedGroup(group)}
      onSelect={(id) => setActiveId(id, group)}
      {...editorHandlers}
    />
  );
  const rightColumn = showRight ? (
    <>
      <Resizer dir="x" onDrag={resizeRight} />
      <div className="right-group" ref={columnRef} style={rightStyle}>
        <div className="right-half" style={{ flexGrow: hasLow ? 1 - lowShare : 1 }}>{rightArea("right")}</div>
        {hasLow && (
          <>
            <Resizer dir="y" onDrag={(d) => setLowShare((s) => clamp(s - d / (columnRef.current?.clientHeight || 1), 0.2, 0.8))} />
            <div className="right-half right-low" style={{ flexGrow: lowShare }}>{rightArea("low")}</div>
          </>
        )}
      </div>
    </>
  ) : null;

  const branchLabel = gitStatus?.branch
    ? `⎇ ${gitStatus.branch}${gitStatus.behind ? ` ↓${gitStatus.behind}` : ""}${gitStatus.ahead ? ` ↑${gitStatus.ahead}` : ""}`
    : null;

  return (
    <div className="app">
      <TitleBar
        label={basename(root)}
        onSearch={() => setQuickOpen("")}
        update={updateInfo}
        toggles={[
          { icon: "layoutSidebar", title: "Kenar çubuğunu aç/kapat (⌘B)", on: sidebarOpen, fn: () => setSidebarOpen((o) => !o) },
          { icon: "layoutPanel", title: "Alt paneli aç/kapat (⌘J)", on: panelOpen, fn: togglePanel },
          {
            icon: "layoutRight",
            title: hasRight ? "Sağ sütunu aç/kapat" : "Sağ sütunda Claude aç",
            on: showRight,
            fn: () => {
              if (!hasRight) return openClaude();
              if (!rightHidden) setFocusedGroup("main");
              setRightHidden(!rightHidden);
            },
          },
        ]}
      />
      <div className="workbench">
        <ActivityBar
          view={view}
          sidebarOpen={sidebarOpen}
          gitBadge={gitStatus?.changes.length ?? 0}
          account={
            <AccountMenu
              hidden={settingsOpen || quickOpen !== null}
              github={github}
              claude={claudeAcc}
              onSettings={(section) => {
                setSettingsSection(section);
                setSettingsOpen(true);
              }}
            />
          }
          onChat={() => openChat()}
          onView={(v) => {
            if (v === view && sidebarOpen) setSidebarOpen(false);
            else showView(v);
          }}
        />
        {sidebarOpen && (
          <>
            <div className="sidebar" style={{ width: sidebarW }}>
              {/* All views stay mounted so their state survives switching */}
              <div className="sidebar-view" style={{ display: view === "files" ? "flex" : "none" }}>
                <FileTree
                  root={root}
                  activePath={activeFile?.path ?? null}
                  onOpenFile={openFile}
                  decorations={decorations}
                  openMenu={openMenu}
                  tabTargets={fileTargets}
                  onRenamed={onRenamed}
                  onDeleted={onDeleted}
                  onOpenTerminal={(dir) => newTerminal({ cwd: dir })}
                  onSendToClaude={sendToClaude}
                  onError={setError}
                />
              </div>
              <div className="sidebar-view" style={{ display: view === "search" ? "flex" : "none" }}>
                <SearchView root={root} focusNonce={searchFocus} onOpenMatch={openMatch} />
              </div>
              <div className="sidebar-view" style={{ display: view === "git" ? "flex" : "none" }}>
                <GitView
                  root={root}
                  status={gitStatus}
                  refresh={refreshGit}
                  fetchState={fetchState}
                  onOpenDiff={(c) => openDiff(c)}
                  onOpenFile={openFile}
                  onShowHistory={showHistory}
                  onDiscarded={reloadFiles}
                  onOpenCommitDiff={openDiff}
                  githubLogin={github?.login ?? null}
                  onConnectGithub={connectGithub}
                />
              </div>
              <div className="sidebar-view" style={{ display: view === "claude" ? "flex" : "none" }}>
                <ClaudeSessions
                  root={root}
                  visible={view === "claude"}
                  openSessionIds={openSessionIds}
                  onResume={(s) => openClaude(s)}
                  onNew={() => openClaude()}
                />
              </div>
            </div>
            <Resizer dir="x" onDrag={(d) => setSidebarW((w) => clamp(w + d, 160, 600))} />
          </>
        )}
        {/* The right column is full height and squeezes the bottom panel too, unless
            the panel is set to span the whole width; the panel itself never moves,
            so shells survive */}
        <div className="main" ref={mainRef}>
          <div className="main-left">
            <div className="main-editor" style={{ display: panelMax && panelOpen ? "none" : undefined }}>
            <EditorArea
              group="main"
              tabs={tabs.filter((t) => groupOf(t) === "main")}
              activeId={active.main}
              current={focusedGroup === "main"}
              focused={focusedGroup === "main" && showRight}
              onFocus={() => setFocusedGroup("main")}
              onSelect={(id) => setActiveId(id, "main")}
              {...editorHandlers}
            />
              {settings.panelFullWidth && rightColumn}
            </div>
          {/* Kept mounted while hidden so shells keep running */}
          <div style={{ display: panelOpen && (terms.length || panelView === "problems") ? "contents" : "none" }}>
            <Resizer dir="y" onDrag={(d) => setPanelH((h) => clamp(h - d, 100, 800))} />
            <div className="main-panel" style={panelMax ? { flex: 1 } : { height: panelH }}>
              <TerminalPanel
                tabs={terms}
                activeId={panelOpen ? activeTerm : null}
                onSelect={setActiveTerm}
                onNew={() => newTerminal()}
                onSplit={splitTerminal}
                onClosePane={closePane}
                view={panelView}
                onView={(v) => {
                  setPanelView(v);
                  if (v === "terminal" && terms.length === 0) newTerminal();
                }}
                problemCount={problems.length}
                problems={
                  <ProblemsList
                    problems={problems}
                    root={root}
                    onOpen={async (p) => {
                      if (await openFile(p.path)) setReveal({ path: p.path, line: p.line, start: p.col - 1, end: p.endCol - 1, nonce: Date.now() });
                    }}
                  />
                }
                onClose={closeTerminal}
                maximized={panelMax}
                onToggleMaximize={() => setPanelMax((m) => !m)}
                widthToggle={showRight ? { full: settings.panelFullWidth, toggle: () => updateSettings({ panelFullWidth: !settings.panelFullWidth }) } : null}
                onHide={() => setPanelOpen(false)}
              />
            </div>
          </div>
          </div>
          {!settings.panelFullWidth && rightColumn}
        </div>
      </div>
      {settingsOpen && (
        <Settings
          version={version}
          onCheckUpdate={updater.checkNow}
          initialSection={settingsSection}
          onClose={() => {
            setSettingsOpen(false);
            setSettingsSection(undefined);
          }}
          github={github}
          claude={claudeAcc}
          onConnectGithub={() => {
            setSettingsOpen(false);
            connectGithub();
          }}
          onConnectClaude={() => {
            setSettingsOpen(false);
            connectClaude();
          }}
          onRefreshAccounts={loadAccounts}
        />
      )}
      {quickOpen !== null && (
        <QuickOpen
          root={root}
          recent={recent}
          commands={commands}
          initialQuery={quickOpen}
          onOpen={openFile}
          onGotoLine={(line) => activeFile && setReveal({ path: activeFile.path, line, start: 0, end: 0, nonce: Date.now() })}
          onClose={() => setQuickOpen(null)}
        />
      )}
      <ContextMenu menu={menu} onClose={() => setMenu(null)} />
      <StatusBar
        left={[
          ...(branchLabel ? [branchLabel] : []),
          {
            label: `⊗ ${problems.filter((p) => p.severity === "error").length}  ⚠ ${problems.filter((p) => p.severity === "warning").length}`,
            title: "Sorunlar (⌘⇧M)",
            onClick: () => runAction("show_problems"),
          },
          root.replace(/^\/Users\/[^/]+/, "~"),
          ...(error ? [`⚠ ${error}`] : []),
        ]}
        right={
          activeFile
            ? [`Sat ${cursor[0]}, Süt ${cursor[1]}`, languageFor(activeFile.path), "UTF-8"]
            : []
        }
        usage={usageBadge(usage, () => {
          setSettingsSection("accounts");
          setSettingsOpen(true);
        })}
        toggles={[
          { label: <><Icon name="terminal" size={14} /> {t("Terminal")}</>, title: "Terminali aç/kapat (⌘J)", on: panelOpen && panelView === "terminal" && terms.length > 0, fn: togglePanel },
          { label: <><Icon name="claude" size={13} className="icon-claude" /> Claude</>, title: "Yeni Claude oturumu (⌘L)", on: false, fn: () => openClaude() },
        ]}
      />
    </div>
  );
}

function ProblemsList({ problems, root, onOpen }: { problems: Problem[]; root: string; onOpen: (p: Problem) => void }) {
  if (!problems.length) return <div className="git-none">{t("Açık dosyalarda sorun bulunmadı.")}</div>;
  const byFile = new Map<string, Problem[]>();
  problems.forEach((p) => byFile.set(p.path, [...(byFile.get(p.path) ?? []), p]));
  return (
    <div className="problems">
      {[...byFile.entries()].map(([path, list]) => (
        <div key={path}>
          <div className="tree-row change-group-head">
            <span>{basename(path)}</span>
            <span className="change-dir">{relativeTo(root, dirname(path))}</span>
            <span className="search-count">{list.length}</span>
          </div>
          {list.map((p, i) => (
            <div key={i} className="tree-row problem-row" onClick={() => onOpen(p)}>
              <span className={`problem-icon ${p.severity}`}>{p.severity === "error" ? "⊗" : p.severity === "warning" ? "⚠" : "ⓘ"}</span>
              <span className="problem-msg">{p.message}</span>
              <span className="problem-src">{p.source ? `${p.source} ` : ""}[{p.line}, {p.col}]</span>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

function UsageBar({ label, value }: { label: string; value: number }) {
  return (
    <span className={`usage-item usage-${level(value)}`}>
      {label}
      <span className="usage-bar"><i style={{ width: `${Math.min(100, value)}%` }} /></span>
      %{value}
    </span>
  );
}

/**
 * "5s %42 · 7g %18" once Claude Code has reported usage. Before that, a muted
 * entry explains what's missing and opens the setting.
 */
function usageBadge(usage: ReturnType<typeof useClaudeUsage>, openSetup: () => void) {
  if (!usage) return null;
  const r = usage.enabled ? usage.rateLimits : null;
  const five = pct(r?.five_hour);
  const week = pct(r?.seven_day);
  if (!r || (five === null && week === null)) {
    return (
      <button
        className="status-toggle usage-badge muted"
        onClick={openSetup}
        title={
          usage.enabled
            ? t("Limitler, giriş yapılmış bir Claude oturumu ilk cevabını verince görünür")
            : t("Claude limitlerini göstermek için tıkla")
        }
      >
        <Icon name="claude" size={12} className="icon-claude" /> {t("Limitler")}
      </button>
    );
  }
  const fmt = (d: Date | null) =>
    d ? d.toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" }) : "?";
  const title = [
    five !== null ? `${t("5 saatlik limit")}: %${five} · ${t("sıfırlanma")} ${fmt(resetTime(r.five_hour))}` : "",
    week !== null ? `${t("Haftalık limit")}: %${week} · ${t("sıfırlanma")} ${fmt(resetTime(r.seven_day))}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return (
    <span className="usage-badge" title={title}>
      <Icon name="claude" size={12} className="icon-claude" />
      {five !== null && <UsageBar label={t("5s")} value={five} />}
      {week !== null && <UsageBar label={t("7g")} value={week} />}
    </span>
  );
}
