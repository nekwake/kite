import { useEffect, useRef, useState } from "react";
import { git } from "./api";
import { useSettings } from "./settings";

export type FetchState = { at: number | null; error: string | null };

const EVERY = 3 * 60_000;
/** Coming back to the window fetches again, but not more often than this */
const FOCUS_GAP = 60_000;

/** Fetches the remotes in the background, so commits others push show up on their own */
export function useAutoFetch(root: string | null, hasRemote: boolean, onFetched: () => void): FetchState {
  const { autoFetch } = useSettings();
  const [state, setState] = useState<FetchState>({ at: null, error: null });
  const done = useRef(onFetched);
  done.current = onFetched;

  useEffect(() => {
    setState({ at: null, error: null });
    if (!root || !hasRemote || !autoFetch) return;
    let live = true;
    let busy = false;
    let last = 0;
    const run = async () => {
      if (busy) return;
      busy = true;
      last = Date.now();
      let error: string | null = null;
      try {
        await git.sync(root, "autofetch");
      } catch (e) {
        error = String(e);
      }
      busy = false;
      if (!live) return;
      setState((s) => ({ at: error ? s.at : Date.now(), error }));
      done.current();
    };
    const onFocus = () => Date.now() - last > FOCUS_GAP && run();
    run();
    const timer = setInterval(() => !document.hidden && run(), EVERY);
    window.addEventListener("focus", onFocus);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [root, hasRemote, autoFetch]);

  return state;
}
