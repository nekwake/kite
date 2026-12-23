import { ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ask } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, basename, relativeTo } from "../lib/api";
import { ApiMessage, getKey, listModels, Model, setKey, StreamResult, streamChat, ToolCall } from "../lib/openrouter";
import { describeCall, isPrivate, MAX_FILE_CHARS, runTool } from "../lib/chatTools";
import { Answer, ChatItem, DEFAULT_MODEL_KEY, getChat, updateChat, useChat } from "../lib/chatStore";
import { DROP_ATTR, DROP_EVENT } from "../lib/drag";
import { updateSettings, useSettings } from "../lib/settings";
import { Icon } from "../lib/icons";
import { t } from "../lib/i18n";
import { KiteLoader } from "./KiteLogo";

type Props = {
  id: string;
  root: string;
  activeFile: string | null;
  onOpenFile: (path: string) => void;
};

const MAX_TOOL_ROUNDS = 8;

/** 128000 is "128K", 1000000 is "1M" and 1048576 is "1.05M" */
const tokens = (n: number) => (n < 999_500 ? `${Math.round(n / 1000)}K` : `${+(n / 1e6).toFixed(2)}M`);

export function ChatView({ id, root, activeFile, onOpenFile }: Props) {
  const chat = useChat(id);
  const [key, setKeyState] = useState<string | null | undefined>(undefined);
  const [models, setModels] = useState<Model[] | null>(null);
  const { draft: input, files } = chat;
  const setInput = (draft: string) => updateChat(id, (c) => ({ ...c, draft }));
  const setFiles = (fn: (files: string[]) => string[]) => updateChat(id, (c) => ({ ...c, files: fn(c.files) }));
  const listRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { freeModelNote } = useSettings();

  useEffect(() => {
    getKey().then(setKeyState).catch(() => setKeyState(null));
    listModels()
      .then((m) => {
        setModels(m);
        // First chat: pick a free model that can use tools
        if (!getChat(id).model) {
          const pick = m.find((x) => x.free && x.tools) ?? m.find((x) => x.free) ?? m[0];
          if (pick) updateChat(id, (c) => ({ ...c, model: pick.id }));
        }
      })
      .catch(() => setModels([]));
  }, [id]);

  // Files dropped from the tree or Finder become attachments
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const onDrop = (e: Event) => setFiles((f) => [...new Set([...f, ...(e as CustomEvent<string[]>).detail])]);
    el.addEventListener(DROP_EVENT, onDrop);
    return () => el.removeEventListener(DROP_EVENT, onDrop);
  });

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [chat.items, chat.asking]);

  // The box is as tall as its text, up to the limit in the styles
  const fitInput = () => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };
  useLayoutEffect(fitInput, [input, key]);
  // Text wraps differently when the column gets another width
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    let width = el.clientWidth;
    const seen = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fitInput();
    });
    seen.observe(el);
    return () => seen.disconnect();
  }, [key]);

  const model = models?.find((m) => m.id === chat.model);

  const send = async () => {
    const text = input.trim();
    if (!text || chat.busy || !key) return;
    const secret = files.filter(isPrivate).map(basename).join(", ");
    if (
      secret &&
      !(await ask(t("{files} şifre ya da anahtar içerebilir. Yine de modele gönderilsin mi?").replace("{files}", () => secret), {
        title: "Kite",
        kind: "warning",
        okLabel: t("Gönder"),
        cancelLabel: t("Vazgeç"),
      }))
    )
      return;
    if (getChat(id).busy) return;
    setInput("");
    const attached = files;
    setFiles(() => []);

    // File contents go to the model, the chat shows just their names
    const parts = [text];
    // Only names go along with a file, never where the project is on this computer
    const label = (f: string) => (f.startsWith(root + "/") ? relativeTo(root, f) : basename(f));
    for (const f of attached) {
      try {
        const body = await api.readFile(f);
        parts.push(`\n\nFile ${label(f)}:\n\`\`\`\n${body.slice(0, MAX_FILE_CHARS)}\n\`\`\``);
      } catch (e) {
        parts.push(`\n\n(Could not read ${label(f)})`);
      }
    }
    const history: ApiMessage[] = chat.history.length
      ? [...chat.history]
      : [{ role: "system", content: SYSTEM_PROMPT }];
    history.push({ role: "user", content: parts.join("") });
    updateChat(id, (c) => ({ ...c, items: [...c.items, { kind: "user", text, files: attached }], history, shared: c.shared || attached.length > 0 }));
    run(history);
  };

  /** Asks before the model reads anything, unless this chat already has permission */
  const allow = (call: ToolCall, signal: AbortSignal): Promise<Answer> => {
    if (signal.aborted) return Promise.resolve("no");
    const c = getChat(id);
    if (c.allowed?.model === c.model && c.allowed.root === root) return Promise.resolve("chat");
    const shown = Date.now();
    return new Promise((resolve) => {
      const answer = (a: Answer) => {
        // The second half of a double click must not approve a card nobody has read
        if (a !== "no" && Date.now() - shown < 500) return;
        signal.removeEventListener("abort", stop);
        updateChat(id, (c) => ({ ...c, asking: null, allowed: a === "chat" ? { model: c.model, root } : c.allowed }));
        resolve(a);
      };
      const stop = () => answer("no");
      signal.addEventListener("abort", stop);
      updateChat(id, (c) => ({ ...c, asking: { what: describeCall(call), answer } }));
    });
  };

  /** Streams replies, running tool calls until the model answers in text */
  const run = async (history: ApiMessage[]) => {
    const abort = new AbortController();
    updateChat(id, (c) => ({ ...c, busy: true, abort }));
    let useTools = model?.tools ?? true;
    let refused = false;
    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        updateChat(id, (c) => ({ ...c, items: [...c.items, { kind: "assistant", text: "", streaming: true }] }));
        let result: StreamResult;
        try {
          result = await streamChat({
            key: key!,
            model: getChat(id).model,
            messages: history,
            tools: useTools,
            signal: abort.signal,
            onText: (full) => setLastAssistant(full, true),
          });
        } catch (e) {
          // Some free models reject tools; retry the same turn without them
          if (useTools && /tool/i.test(String(e))) {
            useTools = false;
            dropLastAssistant();
            round--;
            continue;
          }
          throw e;
        }
        setLastAssistant(result.content, false, result.model);
        if (!result.toolCalls.length) {
          history.push({ role: "assistant", content: result.content });
          break;
        }
        if (!result.content) dropLastAssistant();
        history.push({
          role: "assistant",
          content: result.content || null,
          tool_calls: result.toolCalls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: c.arguments } })),
        });
        for (const call of result.toolCalls) {
          // One "no" holds for the whole reply
          refused ||= (await allow(call, abort.signal)) === "no";
          const { output, summary } = refused
            ? { output: "The user did not allow access to the project. Answer without it.", summary: `${describeCall(call)} · ${t("izin verilmedi")}` }
            : await runTool(call, root);
          updateChat(id, (c) => ({ ...c, items: [...c.items, { kind: "tool", name: call.name, summary }], shared: c.shared || !refused }));
          history.push({ role: "tool", tool_call_id: call.id, content: output });
        }
      }
    } catch (e) {
      if (!abort.signal.aborted) {
        dropEmptyAssistant();
        updateChat(id, (c) => ({ ...c, items: [...c.items, { kind: "error", text: String(e).replace(/^Error: /, "") }] }));
      }
    } finally {
      setLastAssistant(null, false);
      updateChat(id, (c) => ({ ...c, busy: false, abort: null, history }));
    }
  };

  const setLastAssistant = (text: string | null, streaming: boolean, model?: string) =>
    updateChat(id, (c) => {
      const items = [...c.items];
      const i = items.map((x) => x.kind).lastIndexOf("assistant");
      if (i >= 0) {
        const cur = items[i] as Extract<ChatItem, { kind: "assistant" }>;
        items[i] = { kind: "assistant", text: text ?? cur.text, streaming, model: model ?? cur.model };
      }
      return { ...c, items };
    });

  const dropLastAssistant = () =>
    updateChat(id, (c) => {
      const items = [...c.items];
      const i = items.map((x) => x.kind).lastIndexOf("assistant");
      if (i >= 0) items.splice(i, 1);
      return { ...c, items };
    });

  const dropEmptyAssistant = () =>
    updateChat(id, (c) => ({ ...c, items: c.items.filter((x) => !(x.kind === "assistant" && !x.text)) }));

  const pickModel = async (next: string) => {
    if (next === chat.model) return;
    const name = models?.find((m) => m.id === next)?.name ?? next;
    if (
      chat.shared &&
      !(await ask(t("Bu sohbette paylaştığın dosyalar {model} modeline de gönderilir. Geçilsin mi?").replace("{model}", () => name), {
        title: "Kite",
        kind: "warning",
        okLabel: t("Geç"),
        cancelLabel: t("Vazgeç"),
      }))
    )
      return;
    updateChat(id, (c) => ({ ...c, model: next, allowed: null }));
    try {
      localStorage.setItem(DEFAULT_MODEL_KEY, next);
    } catch {}
  };

  if (key === undefined) return <div className="chat-center"><KiteLoader size={22} /></div>;
  if (key === null) return <KeySetup onSaved={setKeyState} />;

  return (
    <div className="chat">
      <div className="chat-list" ref={listRef}>
        {chat.items.length === 0 && (
          <div className="chat-empty">
            <Icon name="sparkle" size={28} />
            <p>{t("Sohbete başla")}</p>
          </div>
        )}
        {chat.items.map((item, i) => (
          <ChatRow key={i} item={item} root={root} models={models} asked={chat.model} onOpenFile={onOpenFile} />
        ))}
        {chat.asking && (
          <div className="chat-ask">
            <b>{t("Model projene bakmak istiyor")}</b>
            <code>{chat.asking.what}</code>
            <small>
              {t("İzin verirsen içerik internet üzerinden modeli sunan şirkete gider.")} {t(".env gibi şifre dosyaları izin versen de gönderilmez.")}
            </small>
            <div>
              <button className="secondary-btn" onClick={() => chat.asking?.answer("no")}>{t("İzin verme")}</button>
              <button className="secondary-btn" onClick={() => chat.asking?.answer("once")}>{t("Bir kez izin ver")}</button>
              <button className="secondary-btn" onClick={() => chat.asking?.answer("chat")}>{t("Bu sohbette izin ver")}</button>
            </div>
          </div>
        )}
      </div>

      {model?.free !== false && freeModelNote && <FreeWarning onClose={() => updateSettings({ freeModelNote: false })} />}

      <div className="chat-composer" ref={composerRef} {...{ [DROP_ATTR]: "" }}>
        {files.length > 0 && (
          <div className="chat-files">
            {files.map((f) => (
              <span key={f} className="chat-chip" title={f}>
                {basename(f)}
                <button onClick={() => setFiles((x) => x.filter((y) => y !== f))}><Icon name="close" size={11} /></button>
              </span>
            ))}
          </div>
        )}
        <textarea
          ref={inputRef}
          className="chat-input"
          placeholder={t("Mesaj yaz…")}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          rows={1}
          spellCheck={false}
        />
        <div className="chat-actions">
          <button
            className="icon-btn"
            title={t("Aktif dosyayı ekle")}
            disabled={!activeFile}
            onClick={() => activeFile && setFiles((f) => [...new Set([...f, activeFile])])}
          >
            <Icon name="filePlus" />
          </button>
          <ModelPicker models={models} value={chat.model} disabled={chat.busy} onChange={pickModel} />
          {model && !model.tools && <span className="chat-note" title={t("Bu model araç kullanamıyor; dosyaları sürükleyip ekleyebilirsin")}>{t("araçsız")}</span>}
          <span className="chat-spacer" />
          {chat.items.length > 0 && (
            <button
              className="icon-btn"
              title={t("Sohbeti temizle")}
              onClick={() => updateChat(id, (c) => ({ ...c, items: [], history: [], allowed: null, shared: false }))}
              disabled={chat.busy}
            >
              <Icon name="trash" />
            </button>
          )}
          {chat.busy ? (
            <button className="secondary-btn" onClick={() => chat.abort?.abort()}>{t("Durdur")}</button>
          ) : (
            <button className="primary-btn" disabled={!input.trim()} title={t("↵ gönderir, ⇧↵ yeni satır açar")} onClick={send}>{t("Gönder")}</button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Says nothing about the user, the project or where it is */
const SYSTEM_PROMPT = [
  "You are a coding assistant inside Kite, a lightweight code editor.",
  "The user has a project open. Tools can read and list its files, search it and show git changes, but the user is asked for permission each time: use them only when the question needs the project, never for greetings or general questions.",
  "Paths you pass to tools are relative to the project root. Be concise. Use Markdown with fenced code blocks. Reply in the language the user writes in.",
].join(" ");

/** Shown with free models until it is closed once */
function FreeWarning({ onClose }: { onClose?: () => void }) {
  return (
    <div className="chat-warning">
      <Icon name="info" size={14} />
      <span>{t("Ücretsiz modelleri sunan şirketler yazdıklarını saklayabilir ve eğitimde kullanabilir.")}</span>
      {onClose && <button className="icon-btn" title={t("Kapat")} onClick={onClose}><Icon name="close" size={13} /></button>}
    </div>
  );
}

type RowProps = { item: ChatItem; root: string; models: Model[] | null; asked: string; onOpenFile: (p: string) => void };

function ChatRow({ item, root, models, asked, onOpenFile }: RowProps) {
  if (item.kind === "user") {
    return (
      <div className="chat-msg user">
        <div className="chat-bubble">{item.text}</div>
        {item.files.length > 0 && (
          <div className="chat-files right">
            {item.files.map((f) => (
              <button key={f} className="chat-chip" onClick={() => onOpenFile(f)}>{relativeTo(root, f)}</button>
            ))}
          </div>
        )}
      </div>
    );
  }
  if (item.kind === "tool") {
    return (
      <div className="chat-tool">
        <Icon name={item.name === "search" ? "search" : item.name === "git_diff" ? "history" : "file"} size={13} />
        {item.summary}
      </div>
    );
  }
  if (item.kind === "error") return <div className="chat-error">{item.text}</div>;
  return (
    <div className="chat-msg assistant">
      {item.text ? <Markdown text={item.text} /> : item.streaming && <KiteLoader size={18} />}
      {item.text && item.model && item.model !== asked && (
        <small className="chat-answered">{t("Yanıtlayan")}: {models?.find((m) => m.id === item.model)?.name ?? item.model}</small>
      )}
    </div>
  );
}

/** Minimal, safe Markdown: fenced code, headings, lists, inline code, bold, links */
function Markdown({ text }: { text: string }) {
  const blocks = useMemo(() => text.split(/(```[\s\S]*?(?:```|$))/g), [text]);
  return (
    <div className="md">
      {blocks.map((b, i) => {
        if (b.startsWith("```")) {
          const body = b.replace(/^```[^\n]*\n?/, "").replace(/```$/, "");
          const lang = b.match(/^```(\w+)/)?.[1];
          return <CodeBlock key={i} code={body} lang={lang} />;
        }
        return <Paragraphs key={i} text={b} />;
      })}
    </div>
  );
}

function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="md-code">
      <div className="md-code-head">
        <span>{lang ?? ""}</span>
        <button
          onClick={() => {
            navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
        >
          {copied ? t("Kopyalandı") : t("Kopyala")}
        </button>
      </div>
      <pre>{code}</pre>
    </div>
  );
}

function Paragraphs({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) out.push(<ul key={`l${out.length}`}>{list.map((l, i) => <li key={i}>{inline(l)}</li>)}</ul>);
    list = [];
  };
  lines.forEach((line, i) => {
    const li = line.match(/^\s*(?:[-*]|\d+\.)\s+(.*)/);
    if (li) return list.push(li[1]);
    flush();
    const h = line.match(/^(#{1,4})\s+(.*)/);
    if (h) out.push(<div key={i} className={`md-h md-h${h[1].length}`}>{inline(h[2])}</div>);
    else if (line.trim()) out.push(<p key={i}>{inline(line)}</p>);
  });
  flush();
  return <>{out}</>;
}

function inline(s: string): ReactNode[] {
  const parts = s.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);
  return parts.map((p, i) => {
    if (p.startsWith("`") && p.endsWith("`") && p.length > 1) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith("**") && p.endsWith("**")) return <b key={i}>{p.slice(2, -2)}</b>;
    const link = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
    if (link) {
      return (
        <a key={i} href="#" onClick={(e) => { e.preventDefault(); openUrl(link[2]); }}>{link[1]}</a>
      );
    }
    return p;
  });
}

function KeySetup({ onSaved }: { onSaved: (k: string) => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="chat-center">
      <div className="chat-setup">
        <Icon name="sparkle" size={28} />
        <h3>OpenRouter</h3>
        <p>{t("Ücretsiz modelleri kullanmak için bir OpenRouter API anahtarı gerekiyor. Anahtar macOS Anahtar Zinciri'nde saklanır.")}</p>
        <FreeWarning />
        <button className="link-btn" onClick={() => openUrl("https://openrouter.ai/keys")}>openrouter.ai/keys ↗</button>
        <input
          className="search-input"
          placeholder="sk-or-v1-…"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          spellCheck={false}
          type="password"
        />
        {error && <div className="git-error">{error}</div>}
        <button
          className="primary-btn"
          disabled={!value.trim()}
          onClick={() =>
            setKey(value.trim())
              .then(() => onSaved(value.trim()))
              .catch((e) => setError(String(e)))
          }
        >
          {t("Kaydet")}
        </button>
      </div>
    </div>
  );
}

function ModelPicker({ models, value, disabled, onChange }: { models: Model[] | null; value: string; disabled: boolean; onChange: (id: string) => void }) {
  // Where the menu stands: it opens upwards from the message box, over anything above the chat
  const [at, setAt] = useState<React.CSSProperties | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = () => setAt(null);
  const open = () => {
    const box = buttonRef.current!.closest(".chat-composer")!.getBoundingClientRect();
    setAt({ left: box.left, bottom: window.innerHeight - box.top + 4, width: Math.min(360, box.width), maxHeight: Math.min(400, box.top - 12) });
  };
  useEffect(() => {
    if (disabled) close();
  }, [disabled]);
  useEffect(() => {
    if (!at) return;
    const outside = (e: PointerEvent) => {
      const el = e.target as Node;
      if (!menuRef.current?.contains(el) && !buttonRef.current?.contains(el)) close();
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("resize", close);
    };
  }, [at]);
  const [q, setQ] = useState("");
  const [freeOnly, setFreeOnly] = useState(true);
  const current = models?.find((m) => m.id === value);
  const shown = (models ?? [])
    .filter((m) => (!freeOnly || m.free) && `${m.name} ${m.id}`.toLowerCase().includes(q.toLowerCase()))
    .slice(0, 200);
  return (
    <div className="model-picker">
      <button ref={buttonRef} className="model-btn" disabled={disabled} onClick={at ? close : open}>
        <span>{current?.name ?? (value || t("Model seç"))}</span>
        {current?.free && <span className="badge-free">{t("ücretsiz")}</span>}
        <Icon name="chevronDown" size={13} />
      </button>
      {at && !disabled && createPortal(
        <div ref={menuRef} className="model-menu" style={at} onKeyDown={(e) => e.key === "Escape" && close()}>
          <input autoFocus className="search-input" placeholder={t("Model ara")} value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="model-free">
            <input type="checkbox" checked={freeOnly} onChange={(e) => setFreeOnly(e.target.checked)} /> {t("Sadece ücretsiz")}
          </label>
          <div className="model-list">
            {models === null && <KiteLoader size={16} />}
            {shown.map((m) => (
              <button
                key={m.id}
                className={`model-item ${m.id === value ? "on" : ""}`}
                onClick={() => {
                  onChange(m.id);
                  close();
                }}
                title={m.id}
              >
                <span className="model-name">{m.name}</span>
                <span className="model-meta">
                  {m.tools && <span title={t("Araç kullanabilir")}>⚒</span>}
                  {m.context ? tokens(m.context) : ""}
                </span>
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
