// Pointer-based drag of tabs, and of files/folders from the tree. Avoids
// HTML5 drag-and-drop, which the WebView reserves for OS file drops.

export const DROP_EVENT = "kite-drop";

/** Elements with this attribute receive a `kite-drop` CustomEvent<string[]> */
export const DROP_ATTR = "data-drop-paths";

const THRESHOLD = 5;

type DragHandlers = {
  /** The pointer moved, once the drag has really begun */
  move: (ev: PointerEvent) => void;
  drop: (ev: PointerEvent) => void;
  /** Runs before the drop, and when Escape cancels the drag */
  end: () => void;
};

/** Follows the pointer with a small label until the button is released or Escape is pressed */
function trackDrag(e: React.PointerEvent, label: string, bodyClass: string, on: DragHandlers) {
  if (e.button !== 0) return;
  const startX = e.clientX;
  const startY = e.clientY;
  let ghost: HTMLDivElement | null = null;

  const move = (ev: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < THRESHOLD) return;
      ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.textContent = label;
      document.body.appendChild(ghost);
      document.body.classList.add(bodyClass);
    }
    ghost.style.transform = `translate(${ev.clientX + 12}px, ${ev.clientY + 8}px)`;
    on.move(ev);
  };
  const stop = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", stop);
    window.removeEventListener("keydown", key, true);
    if (!ghost) return false;
    ghost.remove();
    ghost = null;
    document.body.classList.remove(bodyClass);
    on.end();
    // Swallow the click that follows the drag so the row isn't opened
    const swallow = (c: MouseEvent) => c.stopPropagation();
    window.addEventListener("click", swallow, { capture: true, once: true });
    // Not every drag ends in a click; without this the next real click would be lost
    setTimeout(() => window.removeEventListener("click", swallow, { capture: true }), 50);
    return true;
  };
  const up = (ev: PointerEvent) => {
    if (stop()) on.drop(ev);
  };
  const key = (k: KeyboardEvent) => {
    if (k.key !== "Escape" || !ghost) return;
    k.preventDefault();
    k.stopPropagation();
    stop();
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", stop);
  window.addEventListener("keydown", key, true);
}

/** A place a tab can go: where its outline is drawn and what dropping there does */
export type TabZone = { key: string; rect: { left: number; top: number; width: number; height: number }; drop: () => void };

/** The areas and tab strips a dragged tab or file can open in */
export type TabTargets = {
  zoneAt: (x: number, y: number) => TabZone | null;
  onStrip: (group: string, beforeId?: string) => void;
};

/**
 * Finds what is under the pointer and marks it. Over a tab strip a line shows the new
 * position; elsewhere an outline glides to the area that would be filled.
 */
function tabAim({ zoneAt, onStrip }: TabTargets, cornerPastStrip: boolean) {
  let outline: HTMLDivElement | null = null;
  let line: HTMLDivElement | null = null;
  let shown = "";

  const place = (el: HTMLElement, r: TabZone["rect"]) =>
    Object.assign(el.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  const clear = () => {
    outline?.remove();
    line?.remove();
    outline = line = null;
    shown = "";
  };

  /** The gap in a tab strip nearest to the pointer */
  const stripAt = (x: number, y: number) => {
    const strip = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-tab-strip]");
    if (!strip) return null;
    const tabs = [...strip.querySelectorAll<HTMLElement>("[data-tab-id]")];
    const last = tabs[tabs.length - 1]?.getBoundingClientRect();
    const before = tabs.find((el) => {
      const r = el.getBoundingClientRect();
      return x < r.left + r.width / 2;
    });
    const box = strip.getBoundingClientRect();
    const at = before ? before.getBoundingClientRect().left : (last?.right ?? box.left);
    return { group: strip.dataset.tabStrip!, before: before?.dataset.tabId, past: !!last && x > last.right + 40, at: Math.max(box.left + 1, Math.min(at, box.right - 2)), box };
  };

  /** Marks the target at this point and returns what dropping there does */
  const move = (x: number, y: number): (() => void) | null => {
    const zone = zoneAt(x, y);
    const strip = stripAt(x, y);
    // For a tab, the empty end of the left strip is also the way to the top right corner
    if (strip && !(cornerPastStrip && strip.past && zone && strip.group === "main" && zone.key !== "main")) {
      outline?.remove();
      outline = null;
      shown = "";
      if (!line) {
        line = document.createElement("div");
        line.className = "tab-insert";
        document.body.appendChild(line);
      }
      place(line, { left: strip.at - 1, top: strip.box.top + 4, width: 2, height: strip.box.height - 8 });
      return () => onStrip(strip.group, strip.before);
    }
    line?.remove();
    line = null;
    if (!zone) {
      clear();
      return null;
    }
    show(zone, x, y);
    return zone.drop;
  };

  /** Draws the outline around a target */
  const show = (zone: Pick<TabZone, "key" | "rect">, x: number, y: number) => {
    if (!outline) {
      outline = document.createElement("div");
      outline.className = "drop-preview";
      document.body.appendChild(outline);
      // Grows out of the pointer the first time
      place(outline, { left: x - 40, top: y - 20, width: 80, height: 40 });
      outline.getBoundingClientRect();
    }
    if (shown !== zone.key) {
      shown = zone.key;
      place(outline, zone.rect);
      outline.classList.add("on");
    }
  };

  return { move, show, clear };
}

export function startTabDrag(e: React.PointerEvent, label: string, targets: TabTargets) {
  const aim = tabAim(targets, true);
  let drop: (() => void) | null = null;
  trackDrag(e, label, "dragging-tab", {
    move: (ev) => (drop = aim.move(ev.clientX, ev.clientY)),
    end: aim.clear,
    drop: () => drop?.(),
  });
}

/** Folders in the tree carry this attribute with their path, files with their folder's */
export const DIR_ATTR = "data-tree-dir";

type PathDrag = {
  /** Where the file may open as a tab; left out for folders */
  tabs?: TabTargets;
  /** Which folder the pointer is over; false if the path can't be moved there */
  overDir: (dir: string | null) => boolean;
  moveTo: (dir: string) => void;
};

const SCROLL_EDGE = 26;

/** Drags a tree entry: onto a terminal or chat, into the tabs, or into another folder */
export function startPathDrag(e: React.PointerEvent, path: string, label: string, on: PathDrag) {
  const aim = tabAim(on.tabs ?? { zoneAt: () => null, onStrip: () => {} }, false);
  const tree = e.currentTarget.closest<HTMLElement>(".tree");
  let drop: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;

  const aimAt = (x: number, y: number) => {
    const el = document.elementFromPoint(x, y);
    const target = el?.closest(`[${DROP_ATTR}]`) ?? null;
    const dir = el?.closest(`[${DIR_ATTR}]`)?.getAttribute(DIR_ATTR) ?? null;
    const canMove = on.overDir(dir);

    // Long trees scroll while the pointer rests near their top or bottom
    const box = dir !== null ? tree?.getBoundingClientRect() : undefined;
    const scroll = !box ? 0 : y < box.top + SCROLL_EDGE ? -6 : y > box.bottom - SCROLL_EDGE ? 6 : 0;
    clearInterval(timer);
    if (scroll) {
      timer = setInterval(() => {
        const before = tree!.scrollTop;
        tree!.scrollBy(0, scroll);
        // Another row is under the resting pointer now
        if (tree!.scrollTop !== before) aimAt(x, y);
      }, 16);
    }

    if (target) {
      const { left, top, width, height } = target.getBoundingClientRect();
      aim.show({ key: `${left},${top},${width},${height}`, rect: { left, top, width, height } }, x, y);
    } else if (dir !== null || !on.tabs) aim.clear();
    drop = target
      ? () => target.dispatchEvent(new CustomEvent(DROP_EVENT, { detail: [path] }))
      : dir !== null
        ? canMove ? () => on.moveTo(dir) : null
        : on.tabs ? aim.move(x, y) : null;
  };

  trackDrag(e, label, "dragging-paths", {
    move: (ev) => aimAt(ev.clientX, ev.clientY),
    end: () => {
      clearInterval(timer);
      on.overDir(null);
      aim.clear();
    },
    drop: () => drop?.(),
  });
}

/** Delivers an OS (Finder) drop at window coordinates to the target under it */
export function dropAt(x: number, y: number, paths: string[]) {
  document.elementFromPoint(x, y)?.closest(`[${DROP_ATTR}]`)?.dispatchEvent(new CustomEvent(DROP_EVENT, { detail: paths }));
}
