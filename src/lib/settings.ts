import { useEffect, useState } from "react";

export type Settings = {
  /** "" is the default font */
  editorFont: string;
  lineNumbers: "on" | "relative" | "off";
  cursorStyle: "line" | "block" | "underline";
  renderWhitespace: boolean;
  stickyScroll: boolean;
  fontLigatures: boolean;
  terminalFont: string;
  terminalLineHeight: number;
  terminalCursor: "block" | "bar" | "underline";
  terminalCursorBlink: boolean;
  terminalScrollback: number;
  copyOnSelect: boolean;
  /** Option acts as Meta instead of typing characters like @ and { */
  optionIsMeta: boolean;
  /** Path of the shell for new terminals; "" is the system's */
  shell: string;
  /** Claude sessions' own font size */
  claudeFontSize: number;
  claudePlace: "right" | "main";
  /** Passed to `claude` for new sessions; "" leaves it to Claude's own settings */
  claudeModel: "" | "opus" | "sonnet" | "haiku";
  claudeMode: "" | "plan" | "acceptEdits";
  editorFontSize: number;
  terminalFontSize: number;
  autoSave: boolean;
  minimap: boolean;
  wordWrap: boolean;
  tabSize: number;
  language: "tr" | "en";
  /** Desktop notifications from terminals (Claude finished, bell, OSC 9/777) */
  notifyTerminal: boolean;
  /** Only notify while Kite is in the background */
  notifyOnlyUnfocused: boolean;
  /** Bottom panel spans the whole width, or only the left editor group */
  panelFullWidth: boolean;
  formatOnSave: boolean;
  /** Ask before a drag in the file tree moves something */
  confirmMove: boolean;
  /** Tell that free models may keep what is written, until the note is closed */
  freeModelNote: boolean;
  /** Fetch the remotes in the background every few minutes */
  autoFetch: boolean;
  /** Keep collecting notifications but show no desktop banners */
  doNotDisturb: boolean;
};

const KEY = "kite.settings";
export const DEFAULT_SETTINGS: Settings = {
  editorFont: "",
  lineNumbers: "on",
  cursorStyle: "line",
  renderWhitespace: false,
  stickyScroll: true,
  fontLigatures: false,
  terminalFont: "",
  terminalLineHeight: 1.2,
  terminalCursor: "block",
  terminalCursorBlink: true,
  terminalScrollback: 10000,
  copyOnSelect: false,
  optionIsMeta: false,
  shell: "",
  claudeFontSize: 13,
  claudePlace: "right",
  claudeModel: "",
  claudeMode: "",
  editorFontSize: 13,
  terminalFontSize: 13,
  autoSave: false,
  minimap: false,
  wordWrap: false,
  tabSize: 2,
  language: "tr",
  notifyTerminal: true,
  notifyOnlyUnfocused: true,
  panelFullWidth: false,
  formatOnSave: false,
  confirmMove: true,
  freeModelNote: true,
  autoFetch: true,
  doNotDisturb: false,
};

export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    // Claude's font size used to be the terminal's; keep what the user had
    if (saved.terminalFontSize && !saved.claudeFontSize) saved.claudeFontSize = saved.terminalFontSize;
    return { ...DEFAULT_SETTINGS, ...saved };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

let current = loadSettings();

export const getSettings = () => current;

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch };
  current.editorFontSize = Math.min(28, Math.max(9, current.editorFontSize));
  current.terminalFontSize = Math.min(28, Math.max(9, current.terminalFontSize));
  current.claudeFontSize = Math.min(28, Math.max(9, current.claudeFontSize));
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {}
  window.dispatchEvent(new CustomEvent("kite-settings", { detail: current }));
}

/** ⌘= / ⌘- / ⌘0 scale editor and terminal together */
export function zoom(delta: number | "reset") {
  if (delta === "reset") {
    updateSettings({
      editorFontSize: DEFAULT_SETTINGS.editorFontSize,
      terminalFontSize: DEFAULT_SETTINGS.terminalFontSize,
      claudeFontSize: DEFAULT_SETTINGS.claudeFontSize,
    });
  } else {
    updateSettings({
      editorFontSize: current.editorFontSize + delta,
      terminalFontSize: current.terminalFontSize + delta,
      claudeFontSize: current.claudeFontSize + delta,
    });
  }
}

export function useSettings(): Settings {
  const [s, setS] = useState(current);
  useEffect(() => {
    const on = (e: Event) => setS((e as CustomEvent<Settings>).detail);
    window.addEventListener("kite-settings", on);
    return () => window.removeEventListener("kite-settings", on);
  }, []);
  return s;
}
