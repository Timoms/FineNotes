/**
 * The math symbol table: every symbol group with its grid of symbols, and
 * the "Teach FineNotes my symbols" button. The toolbar's menu and the
 * pop-out window draw the same table.
 *
 * A tap (or a keyboard press) inserts a symbol in the middle of the page in
 * view; a drag drops it where the pen lifts, with a ghost following the
 * pointer. Keys act on pointer events (a Pencil tap may never become a
 * click); `click` serves keyboard activation only.
 */

import type { HostMount } from "../../sdk";

export type SymbolGroups = readonly { label: string; symbols: readonly string[] }[];

/** How far a press must move before it is a drag, px. */
const DRAG_THRESHOLD_PX = 7;

export interface SymbolTableActions {
  /** Put `symbol` on the page: at a client point, or in the middle of the page in view (null). */
  place: (symbol: string, at: { x: number; y: number } | null) => void | Promise<void>;
  /** Open the practice sheet for the math symbols. */
  practice: () => void | Promise<void>;
}

/** Draw the symbol table into `mount.element`. */
export function renderSymbolTable(
  mount: HostMount,
  groups: SymbolGroups,
  actions: SymbolTableActions,
): void {
  const parent = mount.element;
  const place = mount.guard(actions.place);
  const table = parent.createDiv({ cls: "finenotes-x-math-symbols" });
  const cancelDrags: (() => void)[] = [];
  for (const group of groups) {
    const section = table.createDiv({ cls: "finenotes-x-math-symbol-group" });
    section.createDiv({ cls: "finenotes-x-math-symbol-heading", text: group.label });
    const grid = section.createDiv({ cls: "finenotes-x-math-symbol-grid" });
    for (const symbol of group.symbols) {
      cancelDrags.push(symbolButton(grid, mount.overlay, symbol, place));
    }
  }
  // A drag still under way when the table closes leaves no ghost behind.
  mount.onClose(() => cancelDrags.forEach((cancel) => cancel()));
  const practice = parent.createEl("button", {
    cls: "finenotes-x-math-practice clickable-icon",
    text: "Teach FolioWorks my symbols",
  });
  mount.icon(practice.createSpan({ cls: "finenotes-x-math-practice-icon" }), "pen-line");
  practice.addEventListener("click", mount.guard(actions.practice));
}

/**
 * One symbol: tap to insert, drag onto the page to drop it there; the drag
 * ghost lives in `container`. Returns what cancels a drag under way.
 */
function symbolButton(
  grid: HTMLElement,
  container: HTMLElement,
  symbol: string,
  place: (symbol: string, at: { x: number; y: number } | null) => void,
): () => void {
  const button = grid.createEl("button", {
    cls: "finenotes-x-math-symbol clickable-icon",
    text: symbol,
    attr: {
      "aria-label": `Insert ${symbol}`,
      title: "Tap to insert or drag onto the page",
    },
  });
  let drag: {
    id: number;
    x: number;
    y: number;
    moved: boolean;
    ghost: HTMLElement;
  } | null = null;
  const cancel = (): void => {
    drag?.ghost.remove();
    drag = null;
  };
  const moveGhost = (event: PointerEvent): void => {
    if (!drag) return;
    const bounds = container.getBoundingClientRect();
    drag.ghost.setCssStyles({
      left: `${event.clientX - bounds.left}px`,
      top: `${event.clientY - bounds.top}px`,
    });
  };
  button.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    cancel();
    drag = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      moved: false,
      ghost: container.createDiv({ cls: "finenotes-x-math-symbol-ghost", text: symbol }),
    };
    button.setPointerCapture(event.pointerId);
    moveGhost(event);
  });
  button.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > DRAG_THRESHOLD_PX) {
      drag.moved = true;
    }
    moveGhost(event);
  });
  button.addEventListener("pointerup", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    const moved = drag.moved;
    cancel();
    button.releasePointerCapture(event.pointerId);
    place(symbol, moved ? { x: event.clientX, y: event.clientY } : null);
  });
  button.addEventListener("pointercancel", cancel);
  button.addEventListener("lostpointercapture", cancel);
  button.addEventListener("click", (event) => {
    if (event.detail === 0) place(symbol, null);
  });
  return cancel;
}
