import type { Commit } from "./api";

// The graph's colours are its own: they mean the same thing whatever accent is picked.
// Blue is the branch you are on, purple its remote, orange the main branch on the remote.
export const HEAD_COLOR = "#59a4f9";
export const UPSTREAM_COLOR = "#b180d7";
export const BASE_COLOR = "#ea6a1a";
const LANE_COLORS = ["#ffb000", "#e0448c", "#40b0a6", "#b66dff", "#7fbf4d"];

/** A line in the graph and the commit it runs to */
export type Lane = { hash: string; color: string };
/** One history row: the lanes entering it from above and leaving it below */
export type GraphRow = { commit: Commit; col: number; color: string; input: Lane[]; output: Lane[] };

export type RefKind = "head" | "upstream" | "base" | "remote" | "tag" | "branch";
export type RefInfo = { full: string; label: string; kind: RefKind; color?: string; /** Only the remote's copy of a branch shown beside it */ iconOnly?: boolean };

const ORDER: RefKind[] = ["head", "upstream", "base", "branch", "remote", "tag"];
const COLOR: Partial<Record<RefKind, string>> = { head: HEAD_COLOR, upstream: UPSTREAM_COLOR, base: BASE_COLOR };

const fullName = (name: string) => name.replace(/^(HEAD -> |tag: )/, "");

/** The remote's main branch: where origin/HEAD points, otherwise origin/main or origin/master */
function baseRef(commits: Commit[]): string | null {
  const remotes = commits.map((c) => c.refs.map(fullName).filter((r) => r.startsWith("refs/remotes/")));
  const isMain = (r: string) => /\/(main|master)$/.test(r);
  const atHead = remotes.find((rs) => rs.some((r) => r.endsWith("/HEAD")))?.filter((r) => !r.endsWith("/HEAD"));
  return atHead?.find(isMain) ?? atHead?.[0] ?? remotes.flat().find((r) => /^refs\/remotes\/origin\//.test(r) && isMain(r)) ?? null;
}

/** Names on every commit, the important ones first. `upstream` is like "origin/main" */
export function describeRefs(commits: Commit[], upstream?: string | null): Map<string, RefInfo[]> {
  const up = upstream ? `refs/remotes/${upstream}` : null;
  const base = baseRef(commits);
  const out = new Map<string, RefInfo[]>();
  for (const c of commits) {
    if (!c.refs.length) continue;
    const locals = new Set(c.refs.map(fullName).filter((r) => r.startsWith("refs/heads/")).map((r) => r.slice(11)));
    const list = c.refs
      .filter((r) => !/^refs\/remotes\/.*\/HEAD$/.test(r))
      .map((r): RefInfo => {
        const full = fullName(r);
        const remote = full.startsWith("refs/remotes/");
        const kind: RefKind = r.startsWith("HEAD") ? "head" : full === up ? "upstream" : full === base ? "base" : remote ? "remote" : full.startsWith("refs/tags/") ? "tag" : "branch";
        const label = full.replace(/^refs\/(heads|remotes|tags)\//, "");
        return { full, label, kind, color: COLOR[kind], iconOnly: remote && locals.has(label.slice(label.indexOf("/") + 1)) };
      })
      .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    out.set(c.hash, list);
  }
  return out;
}

export function computeGraph(commits: Commit[], refs: Map<string, RefInfo[]>): GraphRow[] {
  const named = (hash: string) => refs.get(hash)?.find((r) => r.color)?.color;
  let next = 0;
  const newColor = () => LANE_COLORS[next++ % LANE_COLORS.length];
  let lanes: Lane[] = [];
  return commits.map((commit) => {
    const input = lanes;
    const [first, ...others] = commit.parents;
    const at = input.findIndex((l) => l.hash === commit.hash);
    const col = at === -1 ? input.length : at;
    const color = named(commit.hash) ?? input[at]?.color ?? newColor();
    // The first parent carries this commit's line on; other lines that ran here end
    const output: Lane[] = [];
    input.forEach((l, i) => {
      if (l.hash !== commit.hash) output.push(l);
      else if (i === col && first) output.push({ hash: first, color });
    });
    if (at === -1 && first) output.push({ hash: first, color });
    for (const p of others) output.push({ hash: p, color: named(p) ?? newColor() });
    lanes = output;
    return { commit, col, color, input, output };
  });
}
