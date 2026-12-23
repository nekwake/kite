// Terminal sessions live outside React: each owns a detached <div> that whatever
// slot shows it appends. Moving a tab between editor groups then re-parents the
// element instead of remounting, so the shell (and Claude) keeps running.

import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "./api";
import { currentAccent } from "./theme";
import { getSettings, Settings } from "./settings";
import { DROP_ATTR, DROP_EVENT } from "./drag";
import { notifyFromTerminal } from "./notify";
import { t } from "./i18n";
import { fontStack } from "./fonts";
import { isWindows } from "./platform";

export type TerminalSession = {
  el: HTMLDivElement;
  refit: () => void;
  focus: () => void;
  dispose: () => void;
};

// VS Code's dark terminal palette; yellow is warmed to amber so it never reads as the accent
const THEME = {
  background: "#121314",
  foreground: "#cccccc",
  cursorAccent: "#121314",
  selectionBackground: "#ffffff30",
  black: "#000000", red: "#cd3131", green: "#0dbc79", yellow: "#e5a50a",
  blue: "#2472c8", magenta: "#bc3fbc", cyan: "#11a8cd", white: "#e5e5e5",
  brightBlack: "#8a8a8a", brightRed: "#f14c4c", brightGreen: "#23d18b",
  brightYellow: "#f5c242", brightBlue: "#3b8eea", brightMagenta: "#d670d6",
  brightCyan: "#29b8db", brightWhite: "#ffffff",
};

/** The settings a running terminal can take over at once */
const liveOptions = (s: Settings, claude: boolean) => ({
  fontFamily: fontStack(s.terminalFont),
  fontSize: claude ? s.claudeFontSize : s.terminalFontSize,
  lineHeight: s.terminalLineHeight,
  cursorStyle: s.terminalCursor,
  cursorBlink: s.terminalCursorBlink,
  scrollback: s.terminalScrollback,
  macOptionIsMeta: s.optionIsMeta,
});

/** The command line for a Claude session, with the choices made in the settings */
export function claudeCommand(sessionId?: string): string {
  const s = getSettings();
  const parts = ["claude"];
  // Claude sends no notifications to terminals it doesn't know; Kite understands
  // iTerm2's kind. PowerShell would mangle the quotes, so Windows goes without.
  if (s.notifyTerminal && !isWindows) parts.push(`--settings '{"preferredNotifChannel":"iterm2"}'`);
  if (s.claudeModel) parts.push(`--model ${s.claudeModel}`);
  if (s.claudeMode) parts.push(`--permission-mode ${s.claudeMode}`);
  if (sessionId) parts.push(`--resume ${sessionId}`);
  return parts.join(" ");
}

/** Text to type for dropped paths: `@relative` mentions for Claude, quoted paths for a shell */
export function pathsForTerminal(paths: string[], cwd: string, claude: boolean): string {
  return (
    paths
      .map((p) => {
        const rel = p.startsWith(cwd + "/") ? p.slice(cwd.length + 1) : p;
        if (claude) return `@${rel}`;
        return /[^\w@%+=:,./-]/.test(rel) ? `'${rel.replace(/'/g, "'\\''")}'` : rel;
      })
      .join(" ") + " "
  );
}

export function createTerminal(opts: { cwd: string; command?: string; onExit: () => void }): TerminalSession {
  const el = document.createElement("div");
  el.className = "terminal-host";
  el.setAttribute(DROP_ATTR, "");

  const isClaude = !!opts.command?.startsWith("claude");
  const term = new Terminal({
    ...liveOptions(getSettings(), isClaude),
    allowProposedApi: true,
    theme: { ...THEME, cursor: currentAccent() },
  });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.loadAddon(new WebLinksAddon((_e, uri) => openUrl(uri)));
  term.open(el);

  const refit = () => {
    if (!el.isConnected || !el.offsetParent) return;
    try {
      fit.fit();
    } catch {}
  };

  let ptyId: number | null = null;
  let disposed = false;

  // Start the shell once the element is on screen and measured, so its first
  // prompt is drawn at the real width (a wrong width leaves stray "%" lines)
  const spawn = () =>
    api
      // Commands Kite types itself need the usual PATH, so they stay in the system's shell
      .ptySpawn(opts.cwd, term.cols, term.rows, opts.command ? "" : getSettings().shell, (e) => {
        if (e.type === "output") term.write(e.data);
        else if (!disposed) opts.onExit();
      })
      .then((id) => {
        if (disposed) {
          api.ptyKill(id);
          return;
        }
        ptyId = id;
        if (opts.command) api.ptyWrite(id, opts.command + "\r");
      })
      .catch((err) => term.write(`\r\n\x1b[31mTerminal açılamadı: ${err}\x1b[0m\r\n`));
  requestAnimationFrame(() => {
    if (disposed) return;
    refit();
    spawn();
  });

  // Notifications: OSC 9 (iTerm2, used by Claude Code), OSC 777 (rxvt), and the bell
  const who = isClaude ? "Claude" : `Terminal · ${opts.cwd.split("/").pop()}`;
  term.parser.registerOscHandler(9, (data) => {
    // OSC 9;4 is progress reporting, not a message
    if (!/^\d+;/.test(data)) notifyFromTerminal(who, data);
    return true;
  });
  term.parser.registerOscHandler(777, (data) => {
    const [kind, title, body] = data.split(";");
    if (kind === "notify") notifyFromTerminal(title || who, body ?? "");
    return true;
  });
  term.onBell(() => notifyFromTerminal(who, t(isClaude ? "Claude seni bekliyor" : "Terminal dikkatini istiyor")));

  term.onData((data) => ptyId !== null && api.ptyWrite(ptyId, data));
  term.onResize(({ cols, rows }) => ptyId !== null && api.ptyResize(ptyId, cols, rows));

  // Copied when the mouse is let go, not on every step of the drag
  const onMouseUp = () => {
    const text = getSettings().copyOnSelect ? term.getSelection() : "";
    if (text) navigator.clipboard.writeText(text).catch(() => {});
  };
  el.addEventListener("mouseup", onMouseUp);

  const ro = new ResizeObserver(refit);
  ro.observe(el);

  const onAccent = (e: Event) => {
    term.options.theme = { ...THEME, cursor: (e as CustomEvent<string>).detail };
  };
  const onSettings = (e: Event) => {
    Object.assign(term.options, liveOptions((e as CustomEvent<Settings>).detail, isClaude));
    refit();
  };
  // Files dragged from the tree or Finder are typed in as paths
  const onDrop = (e: Event) => {
    const paths = (e as CustomEvent<string[]>).detail;
    if (ptyId === null || !paths.length) return;
    api.ptyWrite(ptyId, pathsForTerminal(paths, opts.cwd, isClaude));
    term.focus();
  };
  window.addEventListener("kite-accent", onAccent);
  window.addEventListener("kite-settings", onSettings);
  el.addEventListener(DROP_EVENT, onDrop);

  return {
    el,
    refit,
    focus: () => term.focus(),
    dispose: () => {
      disposed = true;
      ro.disconnect();
      window.removeEventListener("kite-accent", onAccent);
      window.removeEventListener("kite-settings", onSettings);
      el.removeEventListener(DROP_EVENT, onDrop);
      if (ptyId !== null) api.ptyKill(ptyId);
      term.dispose();
      el.remove();
    },
  };
}

// Editor-area terminals (Claude sessions), keyed by tab id
const registry = new Map<string, TerminalSession>();

export function ensureTerminal(id: string, opts: Parameters<typeof createTerminal>[0]): TerminalSession {
  let s = registry.get(id);
  if (!s) {
    s = createTerminal(opts);
    registry.set(id, s);
  }
  return s;
}

/** Disposes registry terminals whose tab is gone */
export function pruneTerminals(liveIds: Set<string>) {
  for (const [id, s] of registry) {
    if (!liveIds.has(id)) {
      s.dispose();
      registry.delete(id);
    }
  }
}

export const focusTerminal = (id: string) => registry.get(id)?.focus();

export const terminalElement = (id: string) => registry.get(id)?.el ?? null;
