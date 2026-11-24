/**
 * Mount one toolbar panel with the control that opened it. The control keeps
 * its identity and listeners while the wrapper participates in the layout.
 */
export class ToolbarExpansion {
  private anchor: HTMLElement | null = null;
  private wrapper: HTMLElement | null = null;
  private observer: ResizeObserver | null = null;
  private contentObserver: MutationObserver | null = null;
  private readonly onScroll = (): void => this.place();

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
}
