import { Icon } from "./icons";

// Small coloured icons per file type, in the spirit of the Seti icons Cursor ships.
// Symbols are drawn: as text characters they came from whatever font had them, each
// in its own size. Only real letters are text, always in the same font.

const SHAPES = {
  lines: "M4 6h16M4 12h16M4 18h10",
  image: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8.5 11a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4 18l5.5-5 3.5 3 3-2.5 5 4.5",
  vector: "M12 3l9 9-9 9-9-9zM12 8.5l3.5 3.5-3.5 3.5L8.5 12z",
  hexagon: "M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5zM9.5 15.5v-7l5 7v-7",
  diamond: "M12 3l9 9-9 9-9-9zM9.5 9.5l5 5M12 12v4",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5.5M12 7.5h.01",
  atom: "M12 13.5a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM12 16c5.5 0 10-1.8 10-4s-4.5-4-10-4-10 1.8-10 4 4.5 4 10 4zM8.5 14c2.8 4.8 6.6 7.7 8.5 6.7s1.3-5.9-1.5-10.7S8.9 2.3 7 3.3s-1.3 5.9 1.5 10.7zM15.5 14c-2.8 4.8-6.6 7.7-8.5 6.7s-1.3-5.9 1.5-10.7S15.1 2.3 17 3.3s1.3 5.9-1.5 10.7z",
  braces: "M9 3.5H8A2.5 2.5 0 0 0 5.5 6v3.5L3 12l2.5 2.5V18A2.5 2.5 0 0 0 8 20.5h1M15 3.5h1A2.5 2.5 0 0 1 18.5 6v3.5L21 12l-2.5 2.5V18a2.5 2.5 0 0 1-2.5 2.5h-1",
  tags: "M8 6l-6 6 6 6M16 6l6 6-6 6",
  hash: "M9.5 3.5l-3 17M17.5 3.5l-3 17M4 9h17M3 15h17",
  markdown: "M2.5 18V6l5 6 5-6v12M18.5 6v11M15 13.5l3.5 3.5 3.5-3.5",
  sliders: "M4 7.5h8M18 7.5h2M4 16.5h2M12 16.5h8M15 10.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM9 19.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  lock: "M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM8 11V7.5a4 4 0 0 1 8 0V11",
  database: "M12 9c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  prompt: "M4 6l6 6-6 6M12 19h8",
  bolt: "M13 2.5L4.5 13.5H12l-1 8 8.5-11H12z",
  box: "M12 3l9 4.5v9L12 21l-9-4.5v-9zM3 7.5l9 4.5 9-4.5M12 12v9",
  license: "M12 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM8.5 13.5L7 21.5l5-2.5 5 2.5-1.5-8",
} as const;

type FileType = { shape?: keyof typeof SHAPES; text?: string; color: string };

const YELLOW = "#e8d44d";
const IMAGE: FileType = { shape: "image", color: "#b48ad4" };
const SHELL: FileType = { shape: "prompt", color: "#8fbf6a" };
const JS: FileType = { text: "JS", color: YELLOW };
const REACT: FileType = { shape: "atom", color: "#4fc3f7" };
const YAML: FileType = { shape: "lines", color: "#d97b7b" };

const BY_EXT: Record<string, FileType> = {
  ts: { text: "TS", color: "#4b9ae8" }, mts: { text: "TS", color: "#4b9ae8" }, cts: { text: "TS", color: "#4b9ae8" },
  js: JS, mjs: JS, cjs: JS, tsx: REACT, jsx: REACT,
  json: { shape: "braces", color: "#e8c04d" }, jsonc: { shape: "braces", color: "#e8c04d" },
  md: { shape: "markdown", color: "#5fa8d3" }, mdx: { shape: "markdown", color: "#f0a33a" },
  css: { shape: "hash", color: "#5fa8d3" }, scss: { shape: "hash", color: "#e06c9f" }, less: { shape: "hash", color: "#5fa8d3" },
  html: { shape: "tags", color: "#e8774d" }, xml: { shape: "tags", color: "#e8a24d" },
  vue: { text: "V", color: "#41b883" }, svelte: { text: "S", color: "#ff5d2d" },
  py: { text: "PY", color: "#5b9bd0" }, rs: { text: "RS", color: "#dea584" }, go: { text: "GO", color: "#00add8" },
  java: { text: "J", color: "#e76f00" }, kt: { text: "K", color: "#a97bff" }, swift: { text: "SW", color: "#f05138" },
  rb: { text: "RB", color: "#e5534b" }, php: { text: "P", color: "#8892bf" }, c: { text: "C", color: "#7986cb" },
  h: { text: "H", color: "#b48ad4" }, cpp: { text: "C+", color: "#7986cb" }, cs: { text: "C#", color: "#b47fd0" },
  sh: SHELL, zsh: SHELL, bash: SHELL, yml: YAML, yaml: YAML,
  toml: { shape: "lines", color: "#b3a08f" }, txt: { shape: "lines", color: "#9a9a9a" },
  sql: { shape: "database", color: "#e8a24d" }, svg: { shape: "vector", color: "#f0a33a" },
  png: IMAGE, jpg: IMAGE, jpeg: IMAGE, gif: IMAGE, webp: IMAGE, ico: IMAGE, icns: IMAGE,
  lock: { shape: "lock", color: "#9a9a9a" }, env: { shape: "sliders", color: "#e8c04d" },
  graphql: { shape: "hexagon", color: "#e535ab" }, dart: { text: "D", color: "#40c4ff" }, lua: { text: "L", color: "#7986cb" },
};

const BY_NAME: Record<string, FileType> = {
  "package.json": { shape: "hexagon", color: "#8bc34a" }, "package-lock.json": { shape: "hexagon", color: "#9a9a9a" },
  "cargo.toml": { text: "RS", color: "#dea584" }, "cargo.lock": { text: "RS", color: "#9a9a9a" },
  dockerfile: { shape: "box", color: "#2496ed" }, ".gitignore": { shape: "diamond", color: "#e8774d" }, ".gitattributes": { shape: "diamond", color: "#e8774d" },
  "readme.md": { shape: "info", color: "#5fa8d3" }, "tsconfig.json": { text: "TS", color: "#4b9ae8" },
  "vite.config.ts": { shape: "bolt", color: "#bd8cff" }, license: { shape: "license", color: "#e8c04d" },
};

export function FileIcon({ name, dir, open }: { name: string; dir?: boolean; open?: boolean }) {
  if (dir) {
    return (
      <svg className="ficon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#c9a86b" strokeWidth="1.8" strokeLinejoin="round">
        {open ? (
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1H7.5a2 2 0 0 0-1.9 1.4L3 19V7zM3 19l2.6-7.6A2 2 0 0 1 7.5 10H21l-2.7 8a2 2 0 0 1-1.9 1H3z" />
        ) : (
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        )}
      </svg>
    );
  }
  const lower = name.toLowerCase();
  const icon = BY_NAME[lower] ?? (lower.startsWith(".env") ? BY_EXT.env : BY_EXT[lower.split(".").pop() ?? ""]);
  if (!icon) return <Icon name="file" size={16} className="ficon ficon-plain" />;
  return (
    <svg className="ficon" width="16" height="16" viewBox="0 0 24 24" aria-hidden>
      {icon.shape ? (
        <path d={SHAPES[icon.shape]} fill="none" stroke={icon.color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <text x="12" y="18" textAnchor="middle" fill={icon.color}>{icon.text}</text>
      )}
    </svg>
  );
}
