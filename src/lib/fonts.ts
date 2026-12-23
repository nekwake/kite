// Code fonts to choose from: JetBrains Mono comes with Kite, the others only if this computer has them
import "@fontsource-variable/jetbrains-mono/wght.css";
import "@fontsource-variable/jetbrains-mono/wght-italic.css";
import type { Settings } from "./settings";

export const DEFAULT_FONT = "";
export const BUNDLED_FONT = "JetBrains Mono";
const BUNDLED_FAMILY = "'JetBrains Mono Variable'";
const FALLBACK = "'SF Mono', Menlo, Consolas, monospace";

const CANDIDATES = [
  "SF Mono", "Menlo", "Monaco", "JetBrainsMono Nerd Font", "Fira Code", "FiraCode Nerd Font",
  "Cascadia Code", "Cascadia Mono", "Consolas", "Hack", "Source Code Pro", "IBM Plex Mono", "Geist Mono",
  "Roboto Mono", "Ubuntu Mono", "Inconsolata", "Iosevka", "MesloLGS NF", "Berkeley Mono", "PT Mono", "Courier New",
];

/** The fonts that can join => and != into one symbol */
const LIGATURE_FONTS = new Set([
  BUNDLED_FONT, "JetBrainsMono Nerd Font", "Fira Code", "FiraCode Nerd Font", "Cascadia Code", "Iosevka", "Berkeley Mono",
]);
export const hasLigatures = (font: string) => LIGATURE_FONTS.has(font);

/** The editor's font: ligatures need one that has them, so without one Kite's own steps in */
export const editorFont = (s: Settings) => (s.fontLigatures && !hasLigatures(s.editorFont) ? BUNDLED_FONT : s.editorFont);

/**
 * CSS font-family for a font picked in the settings ("" is Kite's own choice). An installed
 * JetBrains Mono comes after the bundled one, which has no box drawing or prompt symbols.
 */
export const fontStack = (font: string) =>
  !font ? FALLBACK : `${font === BUNDLED_FONT ? `${BUNDLED_FAMILY}, ` : ""}'${font.replace(/['\\]/g, "")}', ${FALLBACK}`;

/** Editors and terminals measure their font once, so the bundled one has to be there before they open */
export const loadBundledFont = () =>
  Promise.race([
    Promise.all(["", "italic "].map((style) => document.fonts.load(`${style}13px ${BUNDLED_FAMILY}`, "a=>ğ"))),
    new Promise((done) => setTimeout(done, 1000)),
  ]).catch(() => {});

let found: string[] | null = null;

/** A font is there if text set in it is not as wide as in either fallback */
export function installedFonts(): string[] {
  if (found) return found;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return [BUNDLED_FONT];
  const width = (family: string) => {
    ctx.font = `72px ${family}`;
    return ctx.measureText("mmmmmmmmmmlli10OWgğ").width;
  };
  const fallbacks = ["serif", "sans-serif"];
  const plain = fallbacks.map(width);
  return (found = [BUNDLED_FONT, ...CANDIDATES.filter((f) => fallbacks.every((g, i) => width(`'${f}', ${g}`) !== plain[i]))]);
}
