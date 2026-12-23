// Chat state lives outside React so a reply keeps streaming while its tab is hidden.
import { useEffect, useState } from "react";
import { ApiMessage } from "./openrouter";

export type ChatItem =
  | { kind: "user"; text: string; files: string[] }
  | { kind: "assistant"; text: string; streaming?: boolean; model?: string }
  | { kind: "tool"; name: string; summary: string }
  | { kind: "error"; text: string };

export type Answer = "once" | "chat" | "no";

export type Chat = {
  items: ChatItem[];
  /** The message being written and its files, kept here so moving the tab doesn't lose them */
  draft: string;
  files: string[];
  /** What is sent to the API (includes file contents and tool results) */
  history: ApiMessage[];
  model: string;
  /** The model and project the user let read files for the rest of this chat */
  allowed: { model: string; root: string } | null;
  /** The model wants to read something and waits for the user */
  asking: { what: string; answer: (a: Answer) => void } | null;
  /** Project content is in `history`, and would go to the next model too */
  shared: boolean;
  busy: boolean;
  abort: AbortController | null;
};

const chats = new Map<string, Chat>();
const listeners = new Map<string, Set<() => void>>();

export const DEFAULT_MODEL_KEY = "kite.openrouterModel";

export function getChat(id: string): Chat {
  let c = chats.get(id);
  if (!c) {
    let model = "";
    try {
      model = localStorage.getItem(DEFAULT_MODEL_KEY) ?? "";
    } catch {}
    c = { items: [], draft: "", files: [], history: [], model, allowed: null, asking: null, shared: false, busy: false, abort: null };
    chats.set(id, c);
  }
  return c;
}

export function updateChat(id: string, fn: (c: Chat) => Chat) {
  // A closed chat's last reply may still arrive
  const chat = chats.get(id);
  if (!chat) return;
  chats.set(id, fn(chat));
  listeners.get(id)?.forEach((l) => l());
}

/** Stops and forgets chats whose tab is gone, however it was closed */
export function pruneChats(open: Set<string>) {
  for (const [id, chat] of chats) {
    if (open.has(id)) continue;
    chats.delete(id);
    chat.abort?.abort();
  }
}

export function useChat(id: string): Chat {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    if (!listeners.has(id)) listeners.set(id, new Set());
    listeners.get(id)!.add(l);
    return () => {
      listeners.get(id)?.delete(l);
    };
  }, [id]);
  return getChat(id);
}
