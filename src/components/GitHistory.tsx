import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { t } from "../lib/i18n";
import { Icon } from "../lib/icons";
import { Commit, CommitInfo, FileChange, git } from "../lib/api";
import { computeGraph, describeRefs, GraphRow, RefInfo } from "../lib/graph";
import { FileIcon } from "../lib/fileIcons";
import { KiteLoader } from "./KiteLogo";

const ROW = 26;
const COMPACT_ROW = 24;
const LANE = 11;
const FILE_ROW = 24;

const laneX = (i: number) => LANE * (i + 1);
/** Room for the lanes a row really uses, so the message starts right after them */
const rowWidth = (r: GraphRow) => LANE * (Math.max(r.input.length, r.output.length, r.col + 1) + 1);

type Props = {
  root: string;
  onOpenDiff: (change: FileChange, rev: string) => void;
  /** Sidebar variant: no author/date columns, files expand under the commit */
  compact?: boolean;
  /** Changes when the repo moves (commit, pull, checkout) to reload the log */
  refreshKey?: string;
  /** The current branch's remote branch, like "origin/main" */
  upstream?: string | null;
};

export function GitHistory({ root, onOpenDiff, compact, refreshKey, upstream }: Props) {
  const [commits, setCommits] = useState<Commit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Commit | null>(null);
  const [files, setFiles] = useState<FileChange[] | null>(null);

  // Only the newest request may fill the list (a slow one can belong to another project)
  const seq = useRef(0);
  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const list = await git.log(root);
      if (n !== seq.current) return;
      setCommits(list);
      setError(null);
    } catch (e) {
      if (n === seq.current) setError(String(e));
    }
  }, [root]);

  useEffect(() => {
    setCommits(null);
    setSelected(null);
  }, [root]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  useEffect(() => {
    if (!selected) return;
    setFiles(null);
    let live = true;
    git
      .commitFiles(root, selected.hash)
      .then((f) => live && setFiles(f))
      .catch(() => live && setFiles([]));
    return () => {
      live = false;
    };
  }, [root, selected]);

  const refs = useMemo(() => describeRefs(commits ?? [], upstream), [commits, upstream]);
  const rows = useMemo(() => computeGraph(commits ?? [], refs), [commits, refs]);
  const isHead = (c: Commit) => refs.get(c.hash)?.[0]?.kind === "head";
  const hover = useCommitHover(root, refs);

  if (compact) {
    if (error || !commits?.length) return <div className="git-none">{error ?? (commits ? t("Henüz commit yok") : "")}</div>;
    return (
      <div className="history-compact">
        {rows.map((row) => {
          const open = selected?.hash === row.commit.hash;
          return (
            <div key={row.commit.hash}>
              <div
                className={`history-row ${open ? "selected" : ""} ${isHead(row.commit) ? "head" : ""}`}
                onClick={() => setSelected(open ? null : row.commit)}
                {...hover.handlers(row.commit)}
              >
                <GraphCell row={row} height={COMPACT_ROW} head={isHead(row.commit)} />
                <span className="history-subject">
                  {row.commit.subject} <small>{row.commit.author}</small>
                </span>
                <RefChips list={refs.get(row.commit.hash)} max={2} />
              </div>
              {open && (
                <InlineFiles row={row} files={files} onOpen={(f) => onOpenDiff(f, row.commit.hash)} />
              )}
            </div>
          );
        })}
        {hover.card}
      </div>
    );
  }

  if (error) return <div className="history-empty">{error}</div>;
  if (!commits) return <div className="history-empty"><KiteLoader size={22} label={t("Geçmiş yükleniyor…")} /></div>;
  if (commits.length === 0) return <div className="history-empty">{t("Henüz commit yok")}</div>;

  return (
    <div className="history">
      <div className="history-toolbar">
        <span>{commits.length} commit</span>
        <button className="icon-btn" onClick={load} title={t("Yenile")}><Icon name="refresh" /></button>
      </div>
      <div className="history-list">
        {rows.map((row) => (
          <div
            key={row.commit.hash}
            className={`history-row ${selected?.hash === row.commit.hash ? "selected" : ""} ${isHead(row.commit) ? "head" : ""}`}
            onClick={() => setSelected(row.commit)}
            {...hover.handlers(row.commit)}
          >
            <GraphCell row={row} height={ROW} head={isHead(row.commit)} />
            <span className="history-subject">
              {row.commit.subject}
            </span>
            <RefChips list={refs.get(row.commit.hash)} />
            <span className="history-author">{row.commit.author}</span>
            <span className="history-date">{relativeTime(row.commit.time)}</span>
            <span className="history-hash">{row.commit.hash.slice(0, 7)}</span>
          </div>
        ))}
      </div>
      {selected && (
        <div className="history-detail">
          <div className="history-detail-head">
            <b>{selected.subject}</b>
            <span>
              {selected.author} · {new Date(selected.time * 1000).toLocaleString()} · {selected.hash.slice(0, 10)}
            </span>
          </div>
          {files === null ? <KiteLoader size={16} /> : files.map((f) => <FileRow key={f.path} f={f} onOpen={() => onOpenDiff(f, selected.hash)} />)}
        </div>
      )}
      {hover.card}
    </div>
  );
}

const REF_ICON = { head: "target", upstream: "cloud", base: "cloud", remote: "cloud", tag: "tag", branch: "branch" } as const;

function RefChip({ info }: { info: RefInfo }) {
  return (
    <span className={`ref ${info.color ? "ref-named" : ""} ${info.iconOnly ? "ref-icon" : ""}`} style={info.color ? { background: info.color } : undefined} title={info.label}>
      <Icon name={REF_ICON[info.kind]} size={12} />
      {!info.iconOnly && <span>{info.label}</span>}
    </span>
  );
}

/** The branches that matter, one other name, and a count for the rest */
function RefChips({ list, max = 3 }: { list?: RefInfo[]; max?: number }) {
  if (!list?.length) return null;
  const rest = list.slice(max);
  return (
    <span className="refs">
      {list.slice(0, max).map((r) => <RefChip key={r.full} info={r} />)}
      {rest.length > 0 && <span className="ref" title={rest.map((r) => r.label).join("\n")}>+{rest.length}</span>}
    </span>
  );
}

function FileRow({ f, onOpen, indent = 0 }: { f: FileChange; onOpen: () => void; indent?: number }) {
  const slash = f.rel.lastIndexOf("/");
  const name = f.rel.slice(slash + 1);
  return (
    <div className="history-file" style={{ paddingLeft: indent }} onClick={onOpen} title={f.rel}>
      <FileIcon name={name} />
      <span className={`history-file-name ${f.status === "D" ? "deleted" : ""}`}>{name}</span>
      <span className="history-file-dir">{slash > 0 ? f.rel.slice(0, slash) : ""}</span>
      <span className={`change-status s-${f.status}`}>{f.status}</span>
    </div>
  );
}

/** Files of an expanded commit; the graph's lanes keep running down beside them */
function InlineFiles({ row, files, onOpen }: { row: GraphRow; files: FileChange[] | null; onOpen: (f: FileChange) => void }) {
  const height = (files?.length || 1) * FILE_ROW;
  const width = rowWidth(row);
  return (
    <div className="history-inline-files">
      <svg className="history-lanes" width={width} height={height} fill="none" strokeWidth="2">
        {row.output.map((l, i) => <path key={i} d={`M${laneX(i)} 0V${height}`} stroke={l.color} />)}
      </svg>
      {files === null ? (
        <div className="history-file" style={{ paddingLeft: width }}><KiteLoader size={14} /></div>
      ) : (
        files.map((f) => <FileRow key={f.path} f={f} indent={width} onOpen={() => onOpen(f)} />)
      )}
    </div>
  );
}

/** One row of the graph: straight lanes, and rounded corners where lines join or leave */
function GraphCell({ row, height, head }: { row: GraphRow; height: number; head: boolean }) {
  const { input, output, col, color, commit } = row;
  const mid = height / 2;
  const cx = laneX(col);
  const R = LANE;
  const r = 5;
  const paths: React.ReactNode[] = [];

  let out = 0;
  input.forEach((lane, i) => {
    const x = laneX(i);
    if (lane.hash === commit.hash) {
      if (i === col) {
        paths.push(<path key={`in${i}`} d={`M${x} 0V${mid}`} stroke={lane.color} />);
        if (commit.parents.length) out++;
      } else {
        // Another line that ends in this commit
        paths.push(<path key={`in${i}`} d={`M${x} 0V${mid - R}A${R} ${R} 0 0 1 ${x - R} ${mid}H${cx}`} stroke={lane.color} />);
      }
      return;
    }
    const to = laneX(out++);
    paths.push(
      <path
        key={`pass${i}`}
        d={to === x ? `M${x} 0V${height}` : `M${x} 0V${mid - r}A${r} ${r} 0 0 1 ${x - r} ${mid}H${to + r}A${r} ${r} 0 0 0 ${to} ${mid + r}V${height}`}
        stroke={lane.color}
      />,
    );
  });
  if (commit.parents.length) paths.push(<path key="down" d={`M${cx} ${mid}V${height}`} stroke={color} />);
  // The other sides of a merge are the last lanes going out
  const merged = commit.parents.length - 1;
  for (let k = 0; k < merged; k++) {
    const i = output.length - merged + k;
    const x = laneX(i);
    paths.push(<path key={`merge${k}`} d={`M${cx} ${mid}H${x - R}A${R} ${R} 0 0 1 ${x} ${mid + R}V${height}`} stroke={output[i].color} />);
  }

  return (
    <svg className="graph-cell" width={rowWidth(row)} height={height} fill="none" strokeWidth="2">
      {paths}
      {head || merged > 0 ? (
        <>
          <circle className="graph-ring" cx={cx} cy={mid} r="5" stroke={color} />
          {merged > 0 && <circle cx={cx} cy={mid} r="2" fill={color} />}
        </>
      ) : (
        <circle cx={cx} cy={mid} r="4" fill={color} />
      )}
    </svg>
  );
}

// ---- Hover card ----------------------------------------------------------

const infoCache = new Map<string, Promise<CommitInfo>>();

/** Shows a commit card after a short hover; the card stays while the pointer is on it */
function useCommitHover(root: string, refs: Map<string, RefInfo[]>) {
  const [state, setState] = useState<{ commit: Commit; rect: DOMRect } | null>(null);
  const showTimer = useRef<number | undefined>(undefined);
  const hideTimer = useRef<number | undefined>(undefined);

  const cancel = () => {
    window.clearTimeout(showTimer.current);
    window.clearTimeout(hideTimer.current);
  };
  const hideSoon = () => {
    window.clearTimeout(showTimer.current);
    hideTimer.current = window.setTimeout(() => setState(null), 180);
  };
  useEffect(() => cancel, []);

  const handlers = (commit: Commit) => ({
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
      cancel();
      const rect = e.currentTarget.getBoundingClientRect();
      showTimer.current = window.setTimeout(() => setState({ commit, rect }), state ? 80 : 450);
    },
    onMouseLeave: hideSoon,
    onMouseDown: () => {
      cancel();
      setState(null);
    },
  });

  const card = state && (
    <CommitCard root={root} refs={refs.get(state.commit.hash)} commit={state.commit} anchor={state.rect} onEnter={cancel} onLeave={hideSoon} />
  );
  return { handlers, card };
}

function CommitCard({ root, refs, commit, anchor, onEnter, onLeave }: { root: string; refs?: RefInfo[]; commit: Commit; anchor: DOMRect; onEnter: () => void; onLeave: () => void }) {
  const [info, setInfo] = useState<CommitInfo | null>(null);
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: anchor.right + 8, top: anchor.top });

  useEffect(() => {
    const key = `${root}:${commit.hash}`;
    if (!infoCache.has(key)) {
      const request = git.commitInfo(root, commit.hash);
      infoCache.set(key, request);
      request.catch(() => infoCache.delete(key));
    }
    let live = true;
    infoCache.get(key)!.then((i) => live && setInfo(i)).catch(() => {});
    return () => {
      live = false;
    };
  }, [root, commit.hash]);

  // Beside the row, kept inside the window
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    let left = anchor.right + 8;
    if (left + r.width > window.innerWidth - 8) left = Math.max(8, anchor.left + 40);
    const top = Math.max(8, Math.min(anchor.top - 8, window.innerHeight - r.height - 8));
    setPos({ left, top });
  }, [anchor, info]);

  const date = new Date(commit.time * 1000);
  return (
    <div ref={ref} className="commit-card" style={pos} onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <div className="commit-card-head">
        <Avatar name={commit.author} email={commit.email} />
        <b>{commit.author}</b>
        <span className="commit-card-time" title={date.toLocaleString()}>
          <Icon name="history" size={13} /> {relativeTime(commit.time)} ({date.toLocaleString(undefined, { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })})
        </span>
      </div>
      <div className="commit-card-subject">{commit.subject}</div>
      {info?.body && <MessageBody text={info.body} />}
      {!!refs?.length && <div className="commit-card-refs"><RefChips list={refs} max={12} /></div>}
      <div className="commit-card-stats">
        {info ? (
          <>
            {info.files} {t("dosya değişti")}
            {info.insertions > 0 && <span className="stat-add">, {info.insertions} {t("ekleme")}(+)</span>}
            {info.deletions > 0 && <span className="stat-del">, {info.deletions} {t("silme")}(-)</span>}
          </>
        ) : (
          <KiteLoader size={12} />
        )}
      </div>
      <div className="commit-card-foot">
        <span className="commit-card-hash">
          <Icon name="commit" size={13} />
          {commit.hash.slice(0, 7)}
          <button
            title={t("Hash'i kopyala")}
            onClick={() => {
              navigator.clipboard.writeText(commit.hash);
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            }}
          >
            {copied ? "✓" : <Icon name="copy" size={12} />}
          </button>
        </span>
        {info?.webUrl && (
          <>
            <span className="commit-card-sep">|</span>
            <button className="link-btn" onClick={() => openUrl(info.webUrl!)}>
              {info.webUrl.includes("github.com") ? t("GitHub'da aç") : t("Web'de aç")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Commit body: "- " / "* " lines as bullets, the rest as paragraphs */
function MessageBody({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={blocks.length}>{list.map((l, i) => <li key={i}>{l}</li>)}</ul>);
    list = [];
  };
  for (const line of text.split("\n")) {
    const item = line.match(/^\s*[-*•]\s+(.*)/);
    if (item) list.push(item[1]);
    else if (list.length && /^\s{2,}\S/.test(line)) list[list.length - 1] += " " + line.trim();
    else {
      flush();
      if (line.trim()) blocks.push(<p key={blocks.length}>{line.trim()}</p>);
    }
  }
  flush();
  return <div className="commit-card-body">{blocks}</div>;
}

/** GitHub avatar for GitHub no-reply addresses; otherwise the initial */
function Avatar({ name, email }: { name: string; email: string }) {
  const login = email.match(/^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/)?.[1];
  const [failed, setFailed] = useState(false);
  if (login && !failed) {
    return <img className="commit-avatar" src={`https://github.com/${login}.png?size=48`} alt="" onError={() => setFailed(true)} />;
  }
  return <span className="commit-avatar initial">{name.trim()[0]?.toLocaleUpperCase() ?? "?"}</span>;
}

function relativeTime(sec: number): string {
  const diff = Date.now() / 1000 - sec;
  if (diff < 60) return t("az önce");
  if (diff < 3600) return `${Math.floor(diff / 60)} ${t("dk önce")}`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} ${t("sa önce")}`;
  if (diff < 86400 * 30) return `${Math.floor(diff / 86400)} ${t("gün önce")}`;
  return new Date(sec * 1000).toLocaleDateString();
}
