import { keyboardHeight } from "./keyboard";

const KEYBOARD_WATCH_MS = 250;
const TYPING_FIELD =
  'textarea, input:not([type]), input[type="text"], input[type="number"], input[type="search"], input[type="url"], input[type="email"], input[type="tel"], input[type="password"]';

/**
 * Mount one toolbar panel with the control that opened it. The control keeps
 * its identity and listeners while the wrapper participates in the layout.
 */
export class ToolbarExpansion {
  private anchor: HTMLElement | null = null;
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
    if (
      this.anchor === anchor &&
      this.wrapper?.isConnected &&
      anchor.parentElement === this.wrapper
    ) {
      this.place();
      return;
    }
    this.close();
    const parent = anchor.parentElement;
    if (!parent) throw new Error("Cannot expand a toolbar control without a parent");
    const width = anchor.getBoundingClientRect().width;
    const wrapper = parent.createDiv({ cls: "finenotes-x-expansion-anchor" });
    wrapper.setCssStyles({ width: `${width}px` });
    parent.insertBefore(wrapper, anchor);
    wrapper.append(anchor, this.panel);
    const toolbar = anchor.closest<HTMLElement>(".finenotes-x-toolbar");
    const view = anchor.ownerDocument.defaultView;
    wrapper.toggleClass(
      "is-vertical-expansion",
      !!toolbar && view?.getComputedStyle(toolbar).flexDirection === "column",
    );
    this.anchor = anchor;
    this.wrapper = wrapper;
    this.host.addEventListener("scroll", this.onScroll, true);
    this.viewport = view?.visualViewport ?? null;
    this.viewport?.addEventListener("resize", this.onScroll);
    this.viewport?.addEventListener("scroll", this.onScroll);
    this.panel.addEventListener("focusin", this.onFocusIn);
    this.panel.addEventListener("focusout", this.onFocusOut);
    anchor.setAttribute("aria-expanded", "true");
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
  }

  place(): void {
    const anchor = this.anchor;
    const wrapper = this.wrapper;
    if (!anchor || !wrapper) return;
    const hostBounds = this.host.getBoundingClientRect();
    let { left, right, top, bottom } = hostBounds;
    const view = anchor.ownerDocument.defaultView;
    const viewport = view?.visualViewport;
    if (viewport) {
      left = Math.max(left, viewport.offsetLeft);
      right = Math.min(right, viewport.offsetLeft + viewport.width);
      top = Math.max(top, viewport.offsetTop);
      bottom = Math.min(bottom, viewport.offsetTop + viewport.height);
    }
    if (view && anchor.ownerDocument.body) {
      bottom = Math.min(bottom, view.innerHeight - keyboardHeight(anchor.ownerDocument));
    }
    for (
      let parent = wrapper.parentElement;
      parent && parent !== this.host;
      parent = parent.parentElement
    ) {
      if (!view) break;
      const expandable =
        parent.hasClass("finenotes-x-options") || parent.hasClass("finenotes-x-strip-more");
      const style = view.getComputedStyle(parent);
      const bounds = parent.getBoundingClientRect();
      if (/^(auto|scroll|hidden|clip)$/.test(style.overflowX)) {
        left = Math.max(left, bounds.left);
        right = Math.min(right, bounds.right);
      }
      if (!expandable && /^(auto|scroll|hidden|clip)$/.test(style.overflowY)) {
        top = Math.max(top, bounds.top);
        bottom = Math.min(bottom, bounds.bottom);
      }
    }
    const button = anchor.getBoundingClientRect();
    const panelHeight = this.panel.scrollHeight;
    const below = Math.max(0, bottom - button.bottom);
    const above = Math.max(0, button.top - top);
    const upward = panelHeight > below && above > below;
    wrapper.toggleClass("is-expanding-up", upward);
    this.panel.setCssStyles({
      maxWidth: `${Math.max(0, right - left - 16)}px`,
      maxHeight: `${Math.max(0, (upward ? above : below) - 8)}px`,
    });
    const panelWidth = this.panel.getBoundingClientRect().width;
    const offset = Math.min(0, right - 8 - button.left - panelWidth);
    this.panel.setCssStyles({
      left: `${Math.max(left + 8 - button.left, offset)}px`,
    });
  }

  close(): void {
    const anchor = this.anchor;
    const wrapper = this.wrapper;
    this.anchor = null;
    this.wrapper = null;
    if (!anchor || !wrapper) return;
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
    anchor.setAttribute("aria-expanded", "false");
    const parent = wrapper.parentElement;
    if (parent && anchor.parentElement === wrapper) parent.insertBefore(anchor, wrapper);
    this.host.append(this.panel);
    wrapper.remove();
  }

  private stopKeyboardWatch(): void {
    if (this.keyboardWatch === null) return;
    this.panel.ownerDocument.defaultView?.clearInterval(this.keyboardWatch);
    this.keyboardWatch = null;
    this.keyboardFocused = false;
  }
}
