import { keyboardHeight } from "./keyboard";

const KEYBOARD_WATCH_MS = 250;
const TYPING_FIELD =
  'textarea, input:not([type]), input[type="text"], input[type="number"], input[type="search"], input[type="url"], input[type="email"], input[type="tel"], input[type="password"]';
/** Space kept between a panel and the edge of the area it may use, px. */
const EDGE_MARGIN = 8;
/** How far the tab joining a control to its panel reaches past the control, px. */
const TAB_PAD = 2;
/** Space between a control and its panel when no bar edge sets it, px. */
const DEFAULT_GAP = 4;
/** The attached panel's corner radius (styles.css); a shorter shoulder squares the corner, px. */
const PANEL_RADIUS = 20;

type Direction = "down" | "up" | "left" | "right";
const DIRECTIONS: readonly Direction[] = ["down", "up", "left", "right"];

interface Bounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

let nextElementId = 0;

/**
 * Obsidian's desktop status bar floats over the bottom of the window, on top
 * of the view, so a panel reaching under it would be partly hidden. `null`
 * when there is none (mobile) or the user hid it.
 */
function statusBarRect(doc: Document): DOMRect | null {
  const bar = doc.querySelector?.(".status-bar");
  if (!bar) return null;
  const rect = bar.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 ? rect : null;
}

/**
 * Move `element` in the DOM without losing keyboard focus: browsers blur an
 * element when it, or an ancestor, is moved.
 */
function keepFocus(element: HTMLElement, move: () => void): void {
  const focused = element.ownerDocument.activeElement as HTMLElement | null;
  const hadFocus = !!focused && element.contains(focused);
  move();
  if (hadFocus && focused !== element.ownerDocument.activeElement)
    focused?.focus({ preventScroll: true });
}

/** The element's id, giving it a unique one first if it has none. */
export function ensureElementId(element: HTMLElement, prefix: string): string {
  if (!element.id) {
    nextElementId += 1;
    element.id = `finenotes-x-${prefix}-${nextElementId}`;
  }
  return element.id;
}

/**
 * Mount one toolbar panel on the control that opened it.
 *
 * A control on a bar (or anywhere outside another panel) is wrapped together
 * with its panel. The panel floats out of the bar beside the control, so the
 * bar keeps its size, and a tab drawn behind the control joins the two into
 * one shape (styles.css, `.finenotes-x-expansion-anchor`).
 *
 * A control inside another panel opens its panel inline instead, on the line
 * below the control, so nested options read as one accordion rather than a
 * second popup (`.is-inline-expansion`).
 */
export class ToolbarExpansion {
  private anchor: HTMLElement | null = null;
  /** The wrapper holding the control and its panel; `null` for an inline panel. */
  private wrapper: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private contentObserver: MutationObserver | null = null;
  private viewport: VisualViewport | null = null;
  private keyboardWatch: number | null = null;
  private keyboardFocused = false;
  private readonly onScroll = (): void => this.place();
  private readonly onKeyboardTimer = (): void => {
    this.place();
    if (!this.keyboardFocused && keyboardHeight(this.panel.ownerDocument) === 0) {
      this.stopKeyboardWatch();
    }
  };
  private readonly onFocusIn = (event: FocusEvent): void => {
    const target = event.target as HTMLElement | null;
    const view = this.panel.ownerDocument.defaultView;
    if (!view || !target?.matches(TYPING_FIELD)) return;
    this.keyboardFocused = true;
    if (this.keyboardWatch !== null) return;
    this.keyboardWatch = view.setInterval(this.onKeyboardTimer, KEYBOARD_WATCH_MS);
    this.place();
  };
  private readonly onFocusOut = (event: FocusEvent): void => {
    const next = event.relatedTarget as HTMLElement | null;
    if (next && this.panel.contains(next) && next.matches(TYPING_FIELD)) return;
    this.keyboardFocused = false;
    if (this.keyboardWatch !== null) this.onKeyboardTimer();
  };

  constructor(
    private readonly host: HTMLElement,
    private readonly panel: HTMLElement,
  ) {}

  get isOpen(): boolean {
    return this.anchor !== null;
  }

  contains(target: Node): boolean {
    return this.anchor?.contains(target) === true;
  }

  get activeAnchor(): HTMLElement | null {
    return this.anchor;
  }

  open(anchor: HTMLElement): void {
    if (this.anchor === anchor && this.isMounted(anchor)) {
      this.place();
      return;
    }
    this.close();
    const parent = anchor.parentElement;
    if (!parent) throw new Error("Cannot expand a toolbar control without a parent");
    const owner = parent.closest<HTMLElement>(".finenotes-x-options");
    if (owner && owner !== this.panel) this.mountInline(anchor, owner);
    else this.mountOnBar(anchor, parent);
    this.anchor = anchor;
    anchor.addClass("finenotes-x-expansion-tab");
    anchor.setAttribute("aria-expanded", "true");
    anchor.setAttribute("aria-controls", ensureElementId(this.panel, "expansion"));
    // Named by its control, not by a label of its own: Obsidian shows any
    // `aria-label` as a tooltip over the whole panel.
    this.panel.removeAttribute("aria-label");
    this.panel.setAttribute("aria-labelledby", ensureElementId(anchor, "expansion-control"));
    const view = anchor.ownerDocument.defaultView;
    this.host.addEventListener("scroll", this.onScroll, true);
    this.viewport = view?.visualViewport ?? null;
    this.viewport?.addEventListener("resize", this.onScroll);
    this.viewport?.addEventListener("scroll", this.onScroll);
    this.panel.addEventListener("focusin", this.onFocusIn);
    this.panel.addEventListener("focusout", this.onFocusOut);
    this.place();
    if (typeof ResizeObserver === "function") {
      this.observer = new ResizeObserver(() => this.place());
      this.observer.observe(this.panel);
      this.observer.observe(this.host);
    }
    if (typeof MutationObserver === "function") {
      this.contentObserver = new MutationObserver(() => this.place());
      this.contentObserver.observe(this.panel, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }
    // The owner fills the panel after this returns: scroll it into view once laid out.
    if (!this.wrapper) view?.requestAnimationFrame?.(() => this.reveal(anchor));
  }

  /**
   * Scroll the panel holding an inline panel so the control and as much of
   * the inline panel below it as fits are in view; when both do not fit, the
   * control stays at the top, so the two still read as one.
   */
  private reveal(anchor: HTMLElement): void {
    if (this.anchor !== anchor || this.wrapper) return;
    const scroller = this.scrollerOf(this.panel);
    if (!scroller) return;
    const view = scroller.getBoundingClientRect();
    const top = anchor.getBoundingClientRect().top - EDGE_MARGIN;
    const bottom = this.panel.getBoundingClientRect().bottom + EDGE_MARGIN;
    const delta = Math.min(Math.max(0, bottom - view.bottom), top - view.top);
    if (delta !== 0) scroller.scrollTop += delta;
  }

  private scrollerOf(element: HTMLElement): HTMLElement | null {
    const view = element.ownerDocument.defaultView;
    for (let parent = element.parentElement; parent; parent = parent.parentElement) {
      const overflow = view?.getComputedStyle(parent).overflowY;
      const scrolls = overflow === "auto" || overflow === "scroll";
      if (scrolls && parent.scrollHeight > parent.clientHeight) return parent;
      if (parent === this.host) break;
    }
    return null;
  }

  place(): void {
    const anchor = this.anchor;
    if (!anchor) return;
    if (this.wrapper) this.placeOnBar(anchor, this.wrapper);
    else this.placeInline(anchor);
  }

  close(): void {
    const anchor = this.anchor;
    const wrapper = this.wrapper;
    this.anchor = null;
    this.wrapper = null;
    if (!anchor) return;
    this.host.removeEventListener("scroll", this.onScroll, true);
    this.viewport?.removeEventListener("resize", this.onScroll);
    this.viewport?.removeEventListener("scroll", this.onScroll);
    this.viewport = null;
    this.panel.removeEventListener("focusin", this.onFocusIn);
    this.panel.removeEventListener("focusout", this.onFocusOut);
    this.stopKeyboardWatch();
    this.observer?.disconnect();
    this.observer = null;
    this.contentObserver?.disconnect();
    this.contentObserver = null;
    anchor.removeClass("finenotes-x-expansion-tab");
    anchor.setAttribute("aria-expanded", "false");
    anchor.removeAttribute("aria-controls");
    if (wrapper) {
      const parent = wrapper.parentElement;
      if (parent && anchor.parentElement === wrapper)
        keepFocus(anchor, () => parent.insertBefore(anchor, wrapper));
      wrapper.remove();
    }
    this.panel.removeClass("is-inline-expansion", "is-tab-start", "is-tab-end");
    this.panel.setCssStyles({ left: "", top: "", width: "", maxWidth: "", maxHeight: "" });
    this.host.append(this.panel);
  }

  private isMounted(anchor: HTMLElement): boolean {
    if (this.wrapper) return this.wrapper.isConnected && anchor.parentElement === this.wrapper;
    return this.panel.isConnected && this.panel.hasClass("is-inline-expansion");
  }

  /** Wrap the control with the panel; the wrapper keeps the control's size in the bar. */
  private mountOnBar(anchor: HTMLElement, parent: HTMLElement): void {
    const width = anchor.getBoundingClientRect().width;
    const wrapper = parent.createDiv({ cls: "finenotes-x-expansion-anchor" });
    wrapper.setCssStyles({ width: `${width}px` });
    parent.insertBefore(wrapper, anchor);
    keepFocus(anchor, () => wrapper.append(anchor, this.panel));
    const toolbar = anchor.closest<HTMLElement>(".finenotes-x-toolbar");
    const view = anchor.ownerDocument.defaultView;
    wrapper.toggleClass(
      "is-vertical-expansion",
      !!toolbar && view?.getComputedStyle(toolbar).flexDirection === "column",
    );
    this.wrapper = wrapper;
  }

  /** Put the panel on its own line right after the line holding the control. */
  private mountInline(anchor: HTMLElement, owner: HTMLElement): void {
    const last = this.lineEnd(anchor, owner);
    last.parentElement?.insertBefore(this.panel, last.nextElementSibling);
    this.panel.addClass("is-inline-expansion");
  }

  /**
   * The last element on the control's visual line: in a column or a block,
   * the item holding the control; in a wrapping row or a grid, the last item
   * sharing its row. A row that never wraps is one line, so it counts as one
   * item of its own parent.
   */
  private lineEnd(anchor: HTMLElement, owner: HTMLElement): HTMLElement {
    const view = anchor.ownerDocument.defaultView;
    let item = anchor;
    for (let parent = item.parentElement; parent; parent = item.parentElement) {
      const style = view?.getComputedStyle(parent);
      const display = style?.display ?? "block";
      const isRow = display.endsWith("flex") && !style?.flexDirection.startsWith("column");
      if (display.endsWith("grid") || (isRow && style?.flexWrap !== "nowrap")) {
        return this.lastOnLine(item);
      }
      const isLine = isRow || (display.startsWith("inline") && !display.endsWith("flex"));
      if (!isLine || parent === owner) return item;
      item = parent;
    }
    return item;
  }

  private lastOnLine(item: HTMLElement): HTMLElement {
    const lineBottom = item.getBoundingClientRect().bottom;
    let last = item;
    for (let next = item.nextElementSibling; next; next = next.nextElementSibling) {
      const rect = next.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.top >= lineBottom) break;
      last = next as HTMLElement;
    }
    return last;
  }

  /** Where the inline panel's bridge meets the control (styles.css, `--finenotes-x-tab-*`). */
  private placeInline(anchor: HTMLElement): void {
    const control = anchor.getBoundingClientRect();
    const panel = this.panel.getBoundingClientRect();
    const style = anchor.ownerDocument.defaultView?.getComputedStyle(this.panel);
    const borderLeft = Number.parseFloat(style?.borderLeftWidth ?? "") || 0;
    this.panel.setCssProps({
      "--finenotes-x-tab-left": `${control.left - panel.left - borderLeft}px`,
      "--finenotes-x-tab-width": `${control.width}px`,
      "--finenotes-x-tab-gap": `${Math.max(0, panel.top - control.bottom)}px`,
    });
    this.panel.toggleClass("is-tab-start", control.left <= panel.left + 1);
    this.panel.toggleClass("is-tab-end", control.right >= panel.right - 1);
  }

  private placeOnBar(anchor: HTMLElement, wrapper: HTMLElement): void {
    const bounds = this.bounds(wrapper);
    const control = anchor.getBoundingClientRect();
    const bar = anchor.closest<HTMLElement>(".finenotes-x-toolbar")?.getBoundingClientRect();
    const box = wrapper.getBoundingClientRect();
    if (wrapper.hasClass("is-vertical-expansion")) {
      const gapRight = bar ? Math.max(0, bar.right - control.right) : DEFAULT_GAP;
      const gapLeft = bar ? Math.max(0, control.left - bar.left) : DEFAULT_GAP;
      const roomRight = Math.max(0, bounds.right - control.right - gapRight - EDGE_MARGIN);
      const roomLeft = Math.max(0, control.left - gapLeft - bounds.left - EDGE_MARGIN);
      const toRight = roomRight >= roomLeft;
      this.setDirection(wrapper, toRight ? "right" : "left", toRight ? gapRight : gapLeft);
      this.panel.setCssStyles({
        left: "",
        maxWidth: `${toRight ? roomRight : roomLeft}px`,
        maxHeight: `${Math.max(0, bounds.bottom - bounds.top - 2 * EDGE_MARGIN)}px`,
      });
      this.fitWidth(toRight ? roomRight : roomLeft);
      const height = this.panel.getBoundingClientRect().height;
      const top = this.alignTab(
        wrapper,
        control.top,
        control.bottom,
        height,
        bounds.top,
        bounds.bottom,
      );
      this.panel.setCssStyles({ top: `${top - box.top}px` });
      return;
    }
    const gapBelow = bar ? Math.max(0, bar.bottom - control.bottom) : DEFAULT_GAP;
    const gapAbove = bar ? Math.max(0, control.top - bar.top) : DEFAULT_GAP;
    const below = Math.max(0, bounds.bottom - control.bottom - gapBelow - EDGE_MARGIN);
    const above = Math.max(0, control.top - gapAbove - bounds.top - EDGE_MARGIN);
    const upward = this.panel.scrollHeight > below && above > below;
    this.setDirection(wrapper, upward ? "up" : "down", upward ? gapAbove : gapBelow);
    const room = Math.max(0, bounds.right - bounds.left - 2 * EDGE_MARGIN);
    this.panel.setCssStyles({
      top: "",
      maxWidth: `${room}px`,
      maxHeight: `${upward ? above : below}px`,
    });
    this.fitWidth(room);
    const width = this.panel.getBoundingClientRect().width;
    const left = this.alignTab(
      wrapper,
      control.left,
      control.right,
      width,
      bounds.left,
      bounds.right,
    );
    this.panel.setCssStyles({ left: `${left - box.left}px` });
  }

  /**
   * The panel keeps its stylesheet width unless content that cannot shrink
   * (a fixed grid of swatches in a nested well, say) needs more: then it
   * grows to its min-content width, up to `limit`, rather than clip it.
   */
  private fitWidth(limit: number): void {
    this.panel.setCssStyles({ width: "min-content" });
    const needed = this.panel.getBoundingClientRect().width;
    this.panel.setCssStyles({ width: "" });
    const width = this.panel.getBoundingClientRect().width;
    if (needed > width) this.panel.setCssStyles({ width: `${Math.min(needed, limit)}px` });
  }

  /**
   * Line the panel's edge up with the tab's, start side first, so the tab
   * runs straight into it. A panel that does not fit there shifts back just
   * enough, as long as that keeps it mostly on its start side (a panel that
   * grows while open then stays put); otherwise it lines up with the end.
   * A shift that leaves a shoulder beside the tab too short for the corner's
   * curve goes on until the curve fits, rather than leave a squared notch.
   * A panel too narrow for a rounded shoulder beside the tab (a column of
   * buttons) hangs centred below the control instead.
   * Returns the panel's start coordinate and marks the edges the tab meets,
   * squaring each corner whose shoulder is shorter than the corner's radius.
   */
  private alignTab(
    wrapper: HTMLElement,
    start: number,
    end: number,
    size: number,
    min: number,
    max: number,
  ): number {
    const low = min + EDGE_MARGIN;
    const high = max - EDGE_MARGIN;
    const fromStart = start - TAB_PAD;
    const fromEnd = end + TAB_PAD - size;
    const fit = (position: number): number => Math.max(low, Math.min(position, high - size));
    let position: number;
    if (size < end - start + 2 * TAB_PAD + 2 * PANEL_RADIUS) {
      position = fit((start + end - size) / 2);
    } else {
      position = fit(fromStart);
      const endFits = fromEnd >= low && fromEnd + size <= high;
      if (Math.abs(fromStart - position) > size / 2 && endFits) position = fromEnd;
      const shoulder = fromStart - position;
      if (shoulder > 0 && shoulder < PANEL_RADIUS) {
        const rounded = fit(fromStart - PANEL_RADIUS);
        if (fromStart - rounded >= PANEL_RADIUS) position = rounded;
      }
    }
    wrapper.toggleClass("is-tab-start", Math.abs(fromStart - position) < PANEL_RADIUS);
    wrapper.toggleClass("is-tab-end", Math.abs(fromEnd - position) < PANEL_RADIUS);
    return position;
  }

  private setDirection(wrapper: HTMLElement, direction: Direction, gap: number): void {
    for (const each of DIRECTIONS) wrapper.toggleClass(`is-expanding-${each}`, each === direction);
    wrapper.setCssProps({ "--finenotes-x-expansion-gap": `${gap}px` });
  }

  /**
   * The area the panel may use: the view, the visual viewport (pinch zoom),
   * above the on-screen keyboard, and inside any ancestor that clips it.
   */
  private bounds(wrapper: HTMLElement): Bounds {
    let { left, right, top, bottom } = this.host.getBoundingClientRect();
    const view = wrapper.ownerDocument.defaultView;
    const viewport = view?.visualViewport;
    if (viewport) {
      left = Math.max(left, viewport.offsetLeft);
      right = Math.min(right, viewport.offsetLeft + viewport.width);
      top = Math.max(top, viewport.offsetTop);
      bottom = Math.min(bottom, viewport.offsetTop + viewport.height);
    }
    if (view && wrapper.ownerDocument.body) {
      bottom = Math.min(bottom, view.innerHeight - keyboardHeight(wrapper.ownerDocument));
    }
    const statusBar = statusBarRect(wrapper.ownerDocument);
    if (statusBar && statusBar.left < right && statusBar.right > left && statusBar.top > top) {
      bottom = Math.min(bottom, statusBar.top);
    }
    for (
      let parent = wrapper.parentElement;
      view && parent && parent !== this.host;
      parent = parent.parentElement
    ) {
      const style = view.getComputedStyle(parent);
      const rect = parent.getBoundingClientRect();
      if (/^(auto|scroll|hidden|clip)$/.test(style.overflowX)) {
        left = Math.max(left, rect.left);
        right = Math.min(right, rect.right);
      }
      if (/^(auto|scroll|hidden|clip)$/.test(style.overflowY)) {
        top = Math.max(top, rect.top);
        bottom = Math.min(bottom, rect.bottom);
      }
    }
    return { left, right, top, bottom };
  }

  private stopKeyboardWatch(): void {
    if (this.keyboardWatch === null) return;
    this.panel.ownerDocument.defaultView?.clearInterval(this.keyboardWatch);
    this.keyboardWatch = null;
    this.keyboardFocused = false;
  }
}
