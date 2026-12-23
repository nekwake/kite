import { useCallback, useEffect, useRef, useState } from "react";
import { git, GitStatus } from "./api";

/** Polls `git status` while a folder is open, and right away on window focus. */
export function useGitStatus(root: string | null) {
  const [status, setStatus] = useState<GitStatus | null>(null);

  // Answers can arrive late or out of order: an older one never replaces a newer one
  const seq = useRef(0);
  const applied = useRef(0);
  const pending = useRef(0);

  const refresh = useCallback(async () => {
    if (!root) return;
    const n = ++seq.current;
    pending.current++;
    try {
      const s = await git.status(root);
      if (n > applied.current) {
        applied.current = n;
        setStatus(s);
      }
    } catch {
      // Keep the last known status; the next poll tries again
    } finally {
      pending.current--;
    }
  }, [root]);

  useEffect(() => {
    // Requests made for the previous folder no longer count
    applied.current = seq.current;
    setStatus(null);
    refresh();
    // In a big repository one status can take longer than the interval
    const timer = setInterval(() => !pending.current && refresh(), 4000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  return { status, refresh };
}
