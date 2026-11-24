import { afterEach, describe, it, expect, vi } from "vitest";
vi.mock("obsidian", () => import("../fakes/obsidian"));
import { FakeEl } from "../fakes/obsidian";
const { Toolbar } = await import("../../src/view/toolbar");
const { PageSidebar } = await import("../../src/view/page-sidebar");
afterEach(() => vi.unstubAllGlobals());

class Element extends FakeEl {
  ownerDocument = {
    defaultView: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  get isConnected(): boolean {
    return this.parentElement !== null;
  }
  override createEl(tag: string, info?: string | { cls?: string; text?: string }): Element {
    const child = new Element(tag, info);
    this.append(child);
    return child;
  }
  override append(...children: FakeEl[]): void {
    for (const child of children) {
      child.remove();
      super.append(child);
    }
  }
  insertBefore(child: FakeEl, before: FakeEl): void {
    child.remove();
    const index = this.children.indexOf(before);
    if (index < 0) throw new Error("Missing child");
    child.parent = this;
    this.children.splice(index, 0, child);
  }
  override getBoundingClientRect() {
    return { top: 0, bottom: 600, left: 0, right: 800, width: 800, height: 600 };
  }
  removeEventListener(): void {}
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
}

const make = () => {
  const host = new Element();
  const root = host.createDiv({ cls: "is-intelligent-strip" });
  let open = true;
  const toolbar = Object.assign(Object.create(Toolbar.prototype), {
    host,
    optionsEl: root,
    barEl: new FakeEl(),
    expansionParents: [],
    optionsVisible: true,
    itemButtons: new Map(),
    intelligentCollapsed: false,
    applyPosition: vi.fn(),
    popover: null,
    popoverKind: null,
    stripMore: null,
    submenuAnchor: null,
    intelligentDispose: null,
    expansion: {
      get isOpen() {
        return open;
      },
      open: vi.fn(() => (open = true)),
      close: vi.fn(() => (open = false)),
      place: vi.fn(),
      contains: vi.fn(() => false),
    },
  });
  return { host, root, toolbar };
};
describe("Intelligent Strip", () => {
  it("collapses and reopens from tool controls", () => {
    const { root, toolbar } = make();
    const toggle = new FakeEl("button");
    toolbar.itemButtons.set("pen", toggle);
    toolbar.setIntelligentVisible(false);
    expect(root.hasClass("is-intelligent-hidden")).toBe(true);
    expect(toolbar.optionsVisible).toBe(false);
    toolbar.openPopover("ruler", new FakeEl());
    expect(root.hasClass("is-intelligent-hidden")).toBe(false);
    expect(toolbar.optionsVisible).toBe(true);
  });
  it("does not apply legacy floating geometry to attached details", () => {
    const { toolbar } = make();
    toolbar.openPopover("ruler", new FakeEl());
    // No host or anchor geometry is needed for a detail inside the dock.
    expect(() => toolbar.keepPopoverInside(new FakeEl())).not.toThrow();
    expect(toolbar.popover.hasClass("is-side-popover")).toBe(false);
  });
  it("delegates positioning to the item expansion", () => {
    const { toolbar } = make();
    toolbar.placePill();
    expect(toolbar.expansion.place).toHaveBeenCalledOnce();
  });
  it("mounts nested settings inside the strip and returns to the toolkit", () => {
    const { root, toolbar } = make();
    const anchor = root.createEl("button");
    const body = toolbar.openPopover("pens", anchor);
    const child = body.parentElement?.parentElement;
    expect(anchor.parentElement?.children).toContain(child);
    expect(child?.hasClass("has-strip-detail")).toBe(true);
    toolbar.closePopover();
    expect(root.hasClass("has-strip-detail")).toBe(false);
    expect(root.children).toEqual([anchor]);
    expect(toolbar.optionsVisible).toBe(true);
  });
  it("anchors a plugin menu to the actual overflow item and returns to More", () => {
    vi.stubGlobal("getComputedStyle", () => ({ flexDirection: "row" }));
    const { host, root, toolbar } = make();
    const bar = host.createDiv();
    const more = bar.createEl("button");
    const closed = vi.fn();
    toolbar.barEl = bar;
    toolbar.moreButton = more;
    toolbar.stripItems = [];
    toolbar.callbacks = {};
    toolbar.foldedItems = () => [
      {
        label: "Plugin",
        icon: "pen",
        run: (button: HTMLElement) => {
          toolbar.pluginActionAnchor = button;
          toolbar.openPluginPopover("example/menu", "Plugin", closed);
          toolbar.pluginActionAnchor = null;
        },
      },
    ];
    toolbar.toggleStripMore(more);
    const menu = toolbar.stripMore;
    const button = menu.find("finenotes-x-strip-menu-action")!;
    button.dispatch("click");

    expect(toolbar.expansion.activeAnchor).toBe(button);
    expect(toolbar.expansionParents.at(-1)?.stripMore).toBe(menu);
    expect(menu.contains(button)).toBe(true);
    toolbar.closePopover();
    expect(toolbar.optionsEl).toBe(root);
    expect(toolbar.stripMore).toBe(menu);
    expect(menu.contains(button)).toBe(true);
    expect(closed).toHaveBeenCalledOnce();
    toolbar.closeStripMore();
  });
  it("passes the overflow button to a non-foldable toolbar action", () => {
    vi.stubGlobal("getComputedStyle", () => ({ flexDirection: "row" }));
    const { host, toolbar } = make();
    const bar = host.createDiv();
    const more = bar.createEl("button");
    const source = new Element("button");
    const run = vi.fn();
    toolbar.barEl = bar;
    toolbar.moreButton = more;
    toolbar.callbacks = {};
    toolbar.stripItems = [{ id: "pen", visible: true, group: "more" }];
    toolbar.foldable = [];
    toolbar.foldedItems = () => [];
    toolbar.buttonActions = new WeakMap([[source, run]]);
    toolbar.itemButtons.set("pen", source);
    toolbar.toggleStripMore(more);
    const button = toolbar.stripMore.find("finenotes-x-strip-menu-action")!;
    button.dispatch("click");

    expect(run).toHaveBeenCalledWith(button);
    expect(toolbar.stripMore).toBeNull();
  });
  it("anchors a plugin menu to its custom submenu item and restores the submenu", () => {
    const { host, toolbar } = make();
    const anchor = host.createEl("button");
    const source = new FakeEl("button");
    const closed = vi.fn();
    toolbar.itemButtons.set("example/menu", source);
    toolbar.itemSpec = () => ({ label: "Plugin", icon: "pen" });
    toolbar.stripItems = [{ id: "example/menu", visible: true, container: "custom" }];
    toolbar.foldable = [
      {
        button: source,
        run: (button: HTMLElement) => {
          toolbar.pluginActionAnchor = button;
          toolbar.openPluginPopover("example/menu", "Plugin", closed);
          toolbar.pluginActionAnchor = null;
        },
      },
    ];
    toolbar.toggleCustomSubmenu({ key: "custom", name: "Custom" }, anchor);
    const parent = toolbar.popover;
    const button = parent.find("finenotes-x-tool")!;
    button.dispatch("click");

    expect(toolbar.expansion.activeAnchor).toBe(button);
    expect(toolbar.expansionParents.at(-1)?.popover).toBe(parent);
    toolbar.closePopover();
    expect(toolbar.popover).toBe(parent);
    expect(toolbar.popoverKind).toBe("submenu-custom");
    expect(parent.contains(button)).toBe(true);
    expect(closed).toHaveBeenCalledOnce();
    toolbar.closePopover();
  });
  it("anchors sidebar page actions to the chosen menu item", () => {
    const { host, toolbar } = make();
    const more = host.createEl("button");
    const onPageAction = vi.fn((action: string, _index: number, anchor: HTMLElement) => {
      toolbar.openIntelligentTool(action, "Page", anchor, vi.fn());
    });
    const sidebar = Object.assign(Object.create(PageSidebar.prototype), {
      doc: { pages: [{ backdrop: { kind: "plain" } }, { backdrop: { kind: "plain" } }] },
      fixed: false,
      single: false,
      callbacks: {
        onPageAction,
        onPageMenu: (anchor: HTMLElement, entries: unknown[]) =>
          toolbar.openActionMenu(anchor, entries),
      },
    });
    sidebar.showMenu(0, more);
    const menu = toolbar.popover;
    const addBefore = menu
      .findAll("finenotes-x-strip-menu-action")
      .find(
        (button: FakeEl) => button.find("finenotes-x-strip-menu-label")?.text === "Add page before",
      );
    expect(addBefore).toBeDefined();
    addBefore.dispatch("click");
    expect(onPageAction).toHaveBeenCalledWith("add-before", 0, addBefore);
    expect(toolbar.expansion.activeAnchor).toBe(addBefore);
    toolbar.closePopover();
    expect(toolbar.popover).toBe(menu);
  });
  it("preserves sidebar page menu conditions and disabled actions", () => {
    const show = vi.fn();
    const sidebar = Object.assign(Object.create(PageSidebar.prototype), {
      doc: { pages: [{ backdrop: { kind: "plain" }, bookmarked: true, title: "Title" }] },
      fixed: false,
      single: false,
      callbacks: { onPageMenu: show },
    });
    sidebar.showMenu(0, new Element("button"));
    const entries = show.mock.calls[0][1] as Array<{ label?: string; disabled?: boolean }>;
    expect(entries.some((entry) => entry.label === "Remove bookmark")).toBe(true);
    expect(entries.some((entry) => entry.label === "Remove from contents")).toBe(true);
    expect(entries.find((entry) => entry.label === "Move up")?.disabled).toBe(true);
    expect(entries.find((entry) => entry.label === "Delete page")?.disabled).toBe(true);
    sidebar.single = true;
    sidebar.showMenu(0, new Element("button"));
    const single = show.mock.calls[1][1] as Array<{ label?: string }>;
    expect(single.some((entry) => entry.label === "Convert to notebook")).toBe(true);
    expect(single.some((entry) => entry.label === "Add page before")).toBe(false);
  });
  it("opens active drawing-tool options from the clicked nested control", () => {
    const { root, toolbar } = make();
    const button = root.createEl("button");
    toolbar.state = { tool: "text" };
    toolbar.callbacks = {};
    toolbar.buildOptions = vi.fn();
    toolbar.syncActive = vi.fn();
    toolbar.tapTool("text", button);

    expect(toolbar.expansion.activeAnchor).toBe(button);
    expect(toolbar.buildOptions).toHaveBeenCalledWith(true);
    toolbar.setIntelligentVisible(false);
    expect(toolbar.optionsEl).toBe(root);
    expect(root.children).toEqual([button]);
  });
  it.each(["standalone toolbar", "page", "sidebar"])(
    "anchors an external menu to its invoking %s control",
    () => {
      const { host, toolbar } = make();
      const control = host.createEl("button");
      toolbar.openIntelligentTool("add-page", "Add page", control, vi.fn());
      expect(toolbar.expansion.open).toHaveBeenLastCalledWith(control);
      toolbar.closeIntelligentTool("add-page");
    },
  );
  it("closes nested content when its owning plugin menu is disposed", () => {
    const { host, toolbar } = make();
    const anchor = host.createEl("button");
    const closed = vi.fn();
    const nestedClosed = vi.fn();
    toolbar.pluginActionAnchor = anchor;
    const body = toolbar.openPluginPopover("example/menu", "Plugin", closed);
    toolbar.pluginActionAnchor = null;
    const nestedAnchor = body.createEl("button");
    toolbar.openIntelligentTool("nested", "Nested", nestedAnchor, nestedClosed);

    toolbar.closePluginPopover("example/menu", body);

    expect(nestedClosed).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(toolbar.expansionParents).toHaveLength(0);
    expect(toolbar.popover).toBeNull();
  });
  it("offers Back for stickers opened from another menu", () => {
    const { root, toolbar } = make();
    const anchor = root.createEl("button");
    const dispose = vi.fn();
    toolbar.openIntelligentTool("stickers", "Stickers", anchor, dispose);
    const back = toolbar.popover.find("finenotes-x-strip-back")!;
    expect(back).toBeDefined();
    back.dispatch("click");
    expect(toolbar.optionsEl).toBe(root);
    expect(dispose).toHaveBeenCalledOnce();
  });
  it("hides pen tools after the ruler options close", () => {
    const { root, toolbar } = make();
    toolbar.openPopover("ruler", new FakeEl());
    toolbar.closePopover();
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-intelligent-hidden")).toBe(true);
  });
  it("hides the last toolkit after More closes", () => {
    const { root, toolbar } = make();
    toolbar.optionsVisible = true;
    toolbar.stripMore = root.createDiv({ cls: "is-strip-detail" });
    toolbar.closeStripMore();
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-intelligent-hidden")).toBe(true);
  });
  it("cleans up embedded tools when another tool replaces them", () => {
    const { toolbar } = make(),
      dispose = vi.fn();
    toolbar.openIntelligentTool("calculator", "Calculator", new FakeEl(), dispose);
    toolbar.openPopover("eraser-filter", new FakeEl());
    expect(dispose).toHaveBeenCalledOnce();
    expect(toolbar.popoverKind).toBe("eraser-filter");
  });
  it("reports when an external tool was closed", () => {
    const { root, toolbar } = make();
    toolbar.openIntelligentTool("stickers", "Stickers", new FakeEl(), vi.fn());
    expect(root.find("finenotes-x-strip-back")).toBeUndefined();
    expect(toolbar.closeIntelligentTool("stickers")).toBe(true);
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-intelligent-hidden")).toBe(true);
    expect(toolbar.closeIntelligentTool("stickers")).toBe(false);
  });
  it("hides the toolkit when drawing resumes", () => {
    vi.stubGlobal("window", globalThis);
    const { root, toolbar } = make();
    toolbar.optionsVisible = true;
    toolbar.openPopover("widths", new FakeEl());
    toolbar.dismissDrawingPopouts();
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-intelligent-hidden")).toBe(true);
    expect(root.hasClass("is-collapsed")).toBe(false);
    expect(toolbar.popover).toBeNull();
  });
  it("closes expanded options on Escape and restores focus to their owner", () => {
    const { root, toolbar } = make();
    const host = new FakeEl();
    const focus = vi.fn();
    toolbar.host = host;
    toolbar.disposers = [];
    toolbar.expansion.activeAnchor = { isConnected: true, focus };
    host.append(root);
    host.append(toolbar.barEl);
    toolbar.installDismiss();

    const event = root.dispatch("keydown", { key: "Escape" });

    expect(event.defaultPrevented).toBe(true);
    expect(root.hasClass("is-intelligent-hidden")).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
    expect(toolbar.expansion.close).toHaveBeenCalledOnce();
  });
  it("dismisses expanded options on an outside pointer press", () => {
    const { root, toolbar } = make();
    const host = new FakeEl();
    const outside = host.createDiv();
    toolbar.host = host;
    toolbar.disposers = [];
    host.append(root);
    host.append(toolbar.barEl);
    toolbar.installDismiss();

    outside.dispatch("pointerdown", { pointerType: "pen" });

    expect(root.hasClass("is-intelligent-hidden")).toBe(true);
    expect(toolbar.expansion.close).toHaveBeenCalledOnce();
  });
});
