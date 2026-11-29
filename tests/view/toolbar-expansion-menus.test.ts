import { afterEach, describe, it, expect, vi } from "vitest";
vi.mock("obsidian", () => import("../fakes/obsidian"));
import { FakeEl } from "../fakes/obsidian";
import type { Control } from "../../src/sdk";
const { Toolbar } = await import("../../src/view/toolbar");
const { PageSidebar } = await import("../../src/view/page-sidebar");
const { renderControls } = await import("../../src/ui/plugin-dialog");
afterEach(() => vi.unstubAllGlobals());

class Element extends FakeEl {
  focus = vi.fn();
  ownerDocument = {
    defaultView: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    createElementNS: (_namespace: string, tag: string) => new FakeEl(tag),
  };
  get isConnected(): boolean {
    return this.parentElement !== null;
  }
  override createEl(
    tag: string,
    info?: string | { cls?: string; text?: string; attr?: Record<string, string> },
  ): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [name, value] of Object.entries(info.attr)) child.setAttribute(name, value);
    }
    this.append(child);
    return child;
  }
  override append(...children: FakeEl[]): void {
    for (const child of children) {
      child.remove();
      super.append(child);
    }
  }
  insertBefore(child: FakeEl, before: FakeEl | null): void {
    child.remove();
    const index = before ? this.children.indexOf(before) : this.children.length;
    if (index < 0) throw new Error("Missing child");
    child.parent = this;
    this.children.splice(index, 0, child);
  }
  override getBoundingClientRect() {
    return { top: 0, bottom: 600, left: 0, right: 800, width: 800, height: 600 };
  }
  removeEventListener(): void {}
  querySelectorAll(selector: string): FakeEl[] {
    if (selector === "button") return this.children.filter((child) => child.tag === "button");
    return [];
  }
  getAttribute(name: string): string | null {
    return this.attrs[name] ?? null;
  }
}

const make = () => {
  const host = new Element();
  const root = host.createDiv({ cls: "is-tool-expansion" });
  let open = true;
  const toolbar = Object.assign(Object.create(Toolbar.prototype), {
    host,
    optionsEl: root,
    barEl: new FakeEl(),
    expansionParents: [],
    optionsVisible: true,
    itemButtons: new Map(),
    expansionCollapsed: false,
    applyPosition: vi.fn(),
    popover: null,
    popoverKind: null,
    stripMore: null,
    submenuAnchor: null,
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

function openTextFormat(toolbar: ReturnType<typeof make>["toolbar"], body: Element): void {
  const updates = new Set<() => void>();
  const flags = ["bold", "italic"] as const;
  const state = { bold: false, italic: false };
  const render = (parent: HTMLElement, controls: readonly Control[]): void => {
    renderControls(parent, controls, {
      app: {} as never,
      owner: {} as never,
      guard: (callback) => callback,
      watch: (update) => {
        updates.add(update);
      },
      refresh: () => {
        for (const update of updates) update();
      },
      close: () => toolbar.closePluginPopover("text/button", parent),
      openSubmenu: (button, label, children) => {
        const child = toolbar.openPluginSubmenu("text/button", button, label, vi.fn());
        if (child) render(child, children);
      },
    });
  };
  render(body as unknown as HTMLElement, [
    {
      kind: "submenu",
      id: "format-menu",
      label: "Formatting",
      presentation: "text",
      textGraphic: () => ({ kind: "format", active: state.bold || state.italic }),
      children: [
        {
          kind: "option-choices",
          id: "format",
          label: "Text style",
          layout: "row",
          choices: flags.map((id) => ({ id, label: id, text: id[0]! })),
          read: () => flags.filter((id) => state[id]),
          change: (id) => {
            const flag = flags.find((key) => key === id)!;
            state[flag] = !state[flag];
            toolbar.changePluginText({ kind: "style", patch: { [flag]: state[flag] } });
          },
        },
      ],
    },
  ]);
  body.find("finenotes-x-text-control")!.dispatch("click");
}
describe("toolbar expansion menus", () => {
  it("collapses and reopens from tool controls", () => {
    const { root, toolbar } = make();
    const toggle = new FakeEl("button");
    toolbar.itemButtons.set("pen", toggle);
    toolbar.setExpansionVisible(false);
    expect(root.hasClass("is-expansion-hidden")).toBe(true);
    expect(toolbar.optionsVisible).toBe(false);
    toolbar.openPopover("ruler", new FakeEl());
    expect(root.hasClass("is-expansion-hidden")).toBe(false);
    expect(toolbar.optionsVisible).toBe(true);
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
    const moreExpansion = toolbar.optionsEl;
    expect(moreExpansion.hasClass("is-plugin-expansion")).toBe(true);
    expect(toolbar.expansion.activeAnchor).toBe(more);
    const menu = toolbar.stripMore;
    const button = menu.find("finenotes-x-strip-menu-action")!;
    button.dispatch("click");

    expect(toolbar.expansion.activeAnchor).toBe(button);
    expect(toolbar.expansionParents.at(-1)?.stripMore).toBe(menu);
    expect(menu.contains(button)).toBe(true);
    toolbar.closePopover();
    expect(toolbar.optionsEl).toBe(moreExpansion);
    expect(toolbar.stripMore).toBe(menu);
    expect(menu.contains(button)).toBe(true);
    expect(closed).toHaveBeenCalledOnce();
    toolbar.closeStripMore();
    expect(toolbar.optionsEl).toBe(root);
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
  it("moves More to a different invoking control and toggles only the same control", () => {
    const { host, root, toolbar } = make();
    const bar = host.createDiv();
    const first = bar.createEl("button");
    const second = bar.createEl("button");
    toolbar.barEl = bar;
    toolbar.moreButton = first;
    toolbar.callbacks = {};
    toolbar.stripItems = [];
    toolbar.foldedItems = () => [];
    toolbar.toggleStripMore(first);
    expect(toolbar.expansion.activeAnchor).toBe(first);
    expect(first.hasClass("is-active")).toBe(true);
    toolbar.toggleStripMore(second);
    expect(toolbar.expansion.activeAnchor).toBe(second);
    expect(first.hasClass("is-active")).toBe(false);
    expect(second.hasClass("is-active")).toBe(true);
    expect(toolbar.stripMore).not.toBeNull();
    toolbar.toggleStripMore(second);
    expect(toolbar.stripMore).toBeNull();
    expect(second.hasClass("is-active")).toBe(false);
    expect(toolbar.optionsEl).toBe(root);
  });
  it("runs the migrated bookmark action from More and preserves its availability", () => {
    vi.stubGlobal("getComputedStyle", () => ({ flexDirection: "row" }));
    const { host, toolbar } = make();
    const bar = host.createDiv();
    const more = bar.createEl("button");
    const source = new Element("button");
    const run = vi.fn();
    let enabled = false;
    toolbar.barEl = bar;
    toolbar.moreButton = more;
    toolbar.callbacks = { stripActionEnabled: () => enabled };
    toolbar.stripItems = [{ id: "bookmark-page", visible: true, group: "more" }];
    toolbar.foldable = [{ button: source, run }];
    toolbar.foldedItems = () => [];
    toolbar.itemButtons.set("bookmark-page", source);
    toolbar.toggleStripMore(more);
    expect(toolbar.stripMore.find("finenotes-x-strip-menu-action")!.disabled).toBe(true);
    toolbar.closeStripMore();

    enabled = true;
    toolbar.toggleStripMore(more);
    const button = toolbar.stripMore.find("finenotes-x-strip-menu-action")!;
    expect(button.disabled).toBe(false);
    button.dispatch("click");
    expect(run).toHaveBeenCalledWith(button);
    expect(toolbar.stripMore).toBeNull();
  });
  it("uses the accessory item as the anchor and opens its caret only while active", () => {
    const { host, toolbar } = make();
    const bar = host.createEl("div");
    let active = false;
    const anchors: unknown[] = [];
    toolbar.barEl = bar;
    toolbar.practice = false;
    toolbar.beyondWriting = [];
    toolbar.callbacks = {
      pluginItems: () => [
        {
          id: "ruler/button",
          legacyToolbarId: "ruler",
          label: "Ruler",
          icon: "ruler",
          hasOptions: true,
          hideInPractice: true,
        },
      ],
      pluginItemActive: () => active,
      onPluginItem: () => anchors.push(toolbar.pluginActionAnchor),
    };
    toolbar.foldButton = (
      _parent: unknown,
      _rank: number,
      _icon: string,
      _label: string,
      handler: (button: Element) => void,
    ) => {
      const button = Object.assign(bar.createEl("button"), { dataset: {} });
      button.addEventListener("click", () => handler(button));
      return button;
    };
    toolbar.buildPluginItems();
    const button = toolbar.itemButtons.get("ruler") as Element;
    const caret = button.find("finenotes-x-accessory-caret")!;
    caret.dispatch("click");
    expect(anchors).toEqual([]);
    button.dispatch("click");
    expect(anchors).toEqual([button]);
    active = true;
    caret.dispatch("click");
    expect(anchors).toEqual([button, button]);
    expect(toolbar.pluginActionAnchor).toBeNull();
    expect(toolbar.beyondWriting).toContain(button);
  });
  it.each([
    { tool: "select", id: "selection/button", label: "Select (V)", icon: "lasso" },
    { tool: "shape", id: "shape/button", label: "Shapes (S)", icon: "shapes" },
  ])("uses the selectable plugin's existing $tool toolbar slot", ({ tool, id, label, icon }) => {
    const { host, toolbar } = make();
    const bar = host.createEl("div");
    const run = vi.fn();
    toolbar.barEl = bar;
    toolbar.practice = false;
    toolbar.beyondWriting = [];
    toolbar.toolButtons = new Map();
    toolbar.callbacks = {
      pluginItems: () => [
        {
          id,
          legacyToolbarId: tool,
          label,
          icon,
          hasOptions: true,
          selectable: true,
          hideInPractice: true,
        },
      ],
      onPluginItem: run,
    };
    toolbar.foldButton = (
      _parent: unknown,
      _rank: number,
      _icon: string,
      _label: string,
      handler: (button: Element) => void,
      actualTool: string,
    ) => {
      expect(actualTool).toBe(tool);
      const button = Object.assign(bar.createEl("button"), { dataset: {} });
      button.addEventListener("click", () => handler(button));
      return button;
    };

    toolbar.buildPluginItems();
    const button = toolbar.itemButtons.get(tool) as Element;
    expect(toolbar.toolButtons.get(tool)).toBe(button);
    expect(button.hasClass("has-caret")).toBe(true);
    expect(toolbar.beyondWriting).toContain(button);
    button.dispatch("click");
    expect(run).toHaveBeenCalledWith(id);
  });
  it("keeps the laser tool's original caret-free toolbar appearance", () => {
    const { host, toolbar } = make();
    const bar = host.createEl("div");
    const run = vi.fn();
    toolbar.barEl = bar;
    toolbar.practice = false;
    toolbar.beyondWriting = [];
    toolbar.toolButtons = new Map();
    toolbar.callbacks = {
      pluginItems: () => [
        {
          id: "laser/button",
          legacyToolbarId: "laser",
          label: "Laser pointer (L)",
          icon: "pointer",
          hasOptions: true,
          selectable: true,
          showCaret: false,
        },
      ],
      onPluginItem: run,
    };
    toolbar.barButton = (
      _parent: unknown,
      _icon: string,
      _label: string,
      handler: (button: Element) => void,
    ) => {
      const button = Object.assign(bar.createEl("button"), { dataset: {} });
      button.addEventListener("click", () => handler(button));
      return button;
    };
    toolbar.buildPluginItems();
    const button = toolbar.itemButtons.get("laser") as Element;
    expect(toolbar.toolButtons.get("laser")).toBe(button);
    expect(button.hasClass("has-caret")).toBe(false);
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
    button.dispatch("click");
    expect(run).toHaveBeenCalledWith("laser/button");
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
    expect(toolbar.optionsEl.hasClass("is-plugin-expansion")).toBe(true);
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
    const onPageAction = vi.fn((anchor: HTMLElement) => {
      toolbar.openPluginSubmenu("page-templates/add-before", anchor, "Add page", vi.fn());
    });
    const sidebar = Object.assign(Object.create(PageSidebar.prototype), {
      doc: { pages: [{ backdrop: { kind: "plain" } }, { backdrop: { kind: "plain" } }] },
      fixed: false,
      single: false,
      callbacks: {
        onPageAction,
        pageActions: () => [
          {
            id: "page-templates/add-before",
            section: "add",
            label: "Add page before",
            icon: "file-plus",
            run: onPageAction,
          },
        ],
        onPageMenu: (anchor: HTMLElement, entries: unknown[]) =>
          toolbar.openActionMenu(anchor, entries),
      },
    });
    sidebar.showMenu(0, more);
    expect(toolbar.optionsEl.hasClass("is-plugin-expansion")).toBe(true);
    expect(toolbar.expansion.activeAnchor).toBe(more);
    const menu = toolbar.popover;
    const addBefore = menu
      .findAll("finenotes-x-strip-menu-action")
      .find(
        (button: FakeEl) => button.find("finenotes-x-strip-menu-label")?.text === "Add page before",
      );
    expect(addBefore).toBeDefined();
    addBefore.dispatch("click");
    expect(onPageAction).toHaveBeenCalledWith(addBefore);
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
      callbacks: {
        onPageMenu: show,
        pageActions: () => [
          {
            id: "page-bookmarks/sidebar",
            label: "Remove bookmark",
            icon: "bookmark-minus",
            run: vi.fn(),
          },
          {
            id: "page-order/up",
            section: "after-template",
            label: "Move up",
            icon: "arrow-up",
            disabled: true,
            run: vi.fn(),
          },
          {
            id: "page-contents/remove",
            section: "contents",
            label: "Remove from contents",
            icon: "list-x",
            run: vi.fn(),
          },
          {
            id: "page-structure/delete",
            section: "destructive",
            label: "Delete page",
            icon: "trash-2",
            warning: true,
            disabled: true,
            run: vi.fn(),
          },
        ],
      },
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
    toolbar.setExpansionVisible(false);
    expect(toolbar.optionsEl).toBe(root);
    expect(root.children).toEqual([button]);
  });
  it("keeps the parent menu open when a nested pen colour changes", () => {
    const { root, toolbar } = make();
    const button = root.createEl("button");
    toolbar.state = { tool: "pen", color: "#000000", size: 1 };
    toolbar.activeSavedPen = -1;
    toolbar.textTarget = null;
    toolbar.callbacks = { onColorChange: vi.fn() };
    toolbar.quickColors = () => [];
    toolbar.reservedColors = () => [];
    toolbar.keepPenInk = vi.fn();
    toolbar.pillBox = () => null;
    toolbar.stopPillMorph = vi.fn();
    toolbar.morphPill = vi.fn();
    toolbar.syncActive = vi.fn();
    toolbar.eraserSizeButtons = new Map();
    toolbar.shapeButtons = new Map();
    toolbar.beginNestedExpansion(button);
    toolbar.expansionCollapsed = false;
    toolbar.optionsEl.createEl("button", { text: "Pen options" });
    toolbar.changePluginPen({ kind: "color", value: "#ff0000" });

    expect(toolbar.state.color).toBe("#ff0000");
    expect(toolbar.expansionParents).toHaveLength(1);
    expect(root.contains(button)).toBe(true);
    expect(toolbar.expansion.activeAnchor).toBe(button);
    expect(toolbar.optionsEl.children.some((child: FakeEl) => child.text === "Pen options")).toBe(
      true,
    );
    toolbar.closeAllExpansions();
  });
  it.each(["standalone toolbar", "page", "sidebar"])(
    "anchors an SDK menu to its invoking %s control",
    () => {
      const { host, toolbar } = make();
      const control = host.createEl("button");
      toolbar.pluginActionAnchor = control;
      const body = toolbar.openPluginPopover("example/menu", "Plugin", vi.fn());
      toolbar.pluginActionAnchor = null;
      expect(toolbar.expansion.activeAnchor).toBe(control);
      toolbar.closePluginPopover("example/menu", body);
    },
  );
  it("anchors SDK submenus to their own control and disposes each level", () => {
    const { host, toolbar } = make();
    const anchor = host.createEl("button");
    const closed = vi.fn();
    const childClosed = vi.fn();
    toolbar.pluginActionAnchor = anchor;
    const root = toolbar.openPluginPopover("example/menu", "Plugin", closed);
    toolbar.pluginActionAnchor = null;
    expect(toolbar.optionsEl.hasClass("is-plugin-expansion")).toBe(true);
    expect(toolbar.optionsEl.hasClass("is-tool-expansion")).toBe(false);
    const childAnchor = root.createEl("button");
    const child = toolbar.openPluginSubmenu("example/menu", childAnchor, "More", childClosed);

    expect(toolbar.optionsEl.hasClass("is-plugin-expansion")).toBe(true);
    expect(toolbar.optionsEl.hasClass("is-tool-expansion")).toBe(false);
    // Named by their visible titles: an `aria-label` would show as a tooltip
    // over the whole panel in Obsidian.
    const rootTitle = root.find("finenotes-x-popover-title")!;
    const childTitle = child.find("finenotes-x-popover-title")!;
    expect(root.attrs.role).toBe("dialog");
    expect(rootTitle.text).toBe("Plugin");
    expect(root.attrs["aria-labelledby"]).toBe(rootTitle.id);
    expect(root.attrs["aria-label"]).toBeUndefined();
    expect(child.attrs.role).toBe("dialog");
    expect(childTitle.text).toBe("More");
    expect(child.attrs["aria-labelledby"]).toBe(childTitle.id);
    expect(child.attrs["aria-label"]).toBeUndefined();
    expect(toolbar.expansion.activeAnchor).toBe(childAnchor);
    toolbar.closePluginPopover("example/menu", root);
    expect(childClosed).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(toolbar.popover).toBeNull();
    expect(host.contains(child)).toBe(false);
  });
  it("toggles an SDK submenu without closing its parent", () => {
    const { host, toolbar } = make();
    const anchor = host.createEl("button");
    const childClosed = vi.fn();
    toolbar.pluginActionAnchor = anchor;
    const root = toolbar.openPluginPopover("example/menu", "Plugin", vi.fn());
    toolbar.pluginActionAnchor = null;
    const childAnchor = root.createEl("button");
    toolbar.openPluginSubmenu("example/menu", childAnchor, "More", childClosed);

    expect(toolbar.openPluginSubmenu("example/menu", childAnchor, "More", vi.fn())).toBeNull();
    expect(childClosed).toHaveBeenCalledOnce();
    expect(toolbar.popover.contains(root)).toBe(true);
    toolbar.closePluginPopover("example/menu", root);
  });
  it("returns keyboard focus to the invoking control when Escape closes an SDK menu", () => {
    const { host, toolbar } = make();
    const anchor = Object.assign(host.createEl("button"), { focus: vi.fn() });
    const closed = vi.fn();
    toolbar.disposers = [];
    toolbar.installDismiss();
    toolbar.pluginActionAnchor = anchor;
    const body = toolbar.openPluginPopover("example/menu", "Plugin", closed);

    // No back button: the invoking control stays beside its panel instead.
    expect(toolbar.popover.find("finenotes-x-strip-back")).toBeUndefined();
    const event = body.dispatch("keydown", { key: "Escape" });

    expect(event.defaultPrevented).toBe(true);
    expect(anchor.focus).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(toolbar.popover).toBeNull();
    expect(toolbar.expansionParents).toHaveLength(0);
  });
  it("anchors inline colour controls to the overflow/custom invoker rather than a hidden original", () => {
    const { host, toolbar } = make();
    const original = host.createEl("button");
    const invoker = host.createEl("button");
    toolbar.state = { color: "#123456" };
    toolbar.syncActive = vi.fn();
    toolbar.itemButtons.set("colorwheel", original);
    toolbar.toggleQuickColor(invoker);
    expect(invoker.find("finenotes-x-inline-color-track")).toBeDefined();
    expect(original.find("finenotes-x-inline-color-track")).toBeUndefined();
    toolbar.quickColorClose();
    expect(invoker.attrs["aria-expanded"]).toBe("false");
  });
  it("navigates the active SDK menu with arrows/Home/End without stealing slider keys", () => {
    const { host, toolbar } = make();
    const anchor = Object.assign(host.createEl("button"), { tagName: "BUTTON" });
    toolbar.pluginActionAnchor = anchor;
    const body = toolbar.openPluginPopover("example/menu", "Plugin", vi.fn());
    const first = Object.assign(body.createEl("button"), {
      tagName: "BUTTON",
      getClientRects: () => [{}],
      focus: vi.fn(),
    });
    const folded = Object.assign(body.createEl("summary"), {
      tagName: "SUMMARY",
      getClientRects: () => [{}],
      focus: vi.fn(),
    });
    const hidden = Object.assign(body.createEl("button"), {
      tagName: "BUTTON",
      getClientRects: () => [],
      focus: vi.fn(),
    });
    toolbar.popover.querySelectorAll = () => [first, folded, hidden];
    toolbar.disposers = [];
    toolbar.installDismiss();
    anchor.dispatch("keydown", { key: "ArrowUp" });
    expect(folded.focus).toHaveBeenCalledOnce();
    first.dispatch("keydown", { key: "Home" });
    expect(first.focus).toHaveBeenCalledOnce();
    first.dispatch("keydown", { key: "End" });
    expect(folded.focus).toHaveBeenCalledTimes(2);
    expect(hidden.focus).not.toHaveBeenCalled();
    const range = Object.assign(body.createEl("input"), { tagName: "INPUT" });
    expect(range.dispatch("keydown", { key: "ArrowDown" }).defaultPrevented).toBe(false);
  });
  it("closes a plugin menu and its descendants when its root is activated again", () => {
    const { host, toolbar } = make();
    const anchor = host.createEl("button");
    const closed = vi.fn();
    const childClosed = vi.fn();
    toolbar.pluginActionAnchor = anchor;
    const root = toolbar.openPluginPopover("example/menu", "Plugin", closed);
    toolbar.openPluginSubmenu("example/menu", root.createEl("button"), "More", childClosed);

    expect(toolbar.openPluginPopover("example/menu", "Plugin", vi.fn())).toBeNull();
    expect(childClosed).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(toolbar.expansionParents).toHaveLength(0);
    expect(toolbar.popover).toBeNull();
  });
  it("keeps plugin filter switches open and updates their invoking control", () => {
    const { host, toolbar } = make();
    const anchor = host.createEl("button");
    toolbar.pluginActionAnchor = anchor;
    const body = toolbar.openPluginPopover("eraser/standard", "Eraser", vi.fn());
    let value = "all";
    const controls: Control[] = [
      {
        kind: "switch-menu",
        id: "filter",
        label: "Eraser erases",
        heading: "What the eraser erases",
        fallback: { id: "all", label: "All ink", icon: "layers" },
        choices: [
          {
            id: "highlighter",
            label: "Erase highlighter only",
            currentLabel: "Highlighter only",
            icon: "highlighter",
          },
          { id: "pen", label: "Erase pen only", currentLabel: "Pen only", icon: "pen-line" },
        ],
        read: () => value,
        change: (next) => {
          value = next;
        },
      },
    ];
    const render = (parent: HTMLElement, items: readonly Control[]): void => {
      renderControls(parent, items, {
        app: {} as never,
        owner: {} as never,
        guard: (callback) => callback,
        openSubmenu: (button, title, children) => {
          const nested = toolbar.openPluginSubmenu("eraser/standard", button, title, vi.fn());
          if (nested) render(nested, children);
        },
      });
    };
    render(body, controls);
    const button = body.find("finenotes-x-eraserfilter");
    const label = button.find("finenotes-x-eraserfilter-label");
    button.dispatch("click");
    const popover = toolbar.popover;
    const highlighter = popover.findAll("finenotes-x-switch-row")[0];
    highlighter.dispatch("click");

    expect(value).toBe("highlighter");
    expect(toolbar.popover).toBe(popover);
    expect(toolbar.expansion.activeAnchor).toBe(button);
    expect(label.text).toBe("Highlighter only");
    expect(button.attrs["aria-label"]).toBe("Eraser erases: Highlighter only");
    expect(popover.findAll("finenotes-x-switch-row")[0].hasClass("is-on")).toBe(true);
    popover.findAll("finenotes-x-switch-row")[1].dispatch("click");
    expect(value).toBe("pen");
    expect(label.text).toBe("Pen only");
    expect(popover.findAll("finenotes-x-switch-row")[0].hasClass("is-on")).toBe(false);
    expect(popover.findAll("finenotes-x-switch-row")[1].hasClass("is-on")).toBe(true);
    popover.findAll("finenotes-x-switch-row")[1].dispatch("click");
    expect(value).toBe("all");
    toolbar.closePopover();
  });
  it("anchors the size slider to its control and keeps presets, preview and reset in sync", () => {
    const { host, toolbar } = make();
    const anchor = host.createEl("button");
    toolbar.pluginActionAnchor = anchor;
    const body = toolbar.openPluginPopover("eraser/standard", "Eraser", vi.fn());
    let size = 24;
    const controls: Control[] = [
      {
        kind: "size-picker",
        id: "size",
        label: "Eraser size",
        read: () => ({
          value: size,
          quick: [10, 24, 48],
          presets: [10, 24, 48],
          stops: [10, 24, 48],
          defaultValue: 24,
          previewScale: 2,
        }),
        format: (value) => `${value} px`,
        change: (value) => {
          size = value;
        },
      },
    ];
    const render = (parent: HTMLElement, items: readonly Control[]): void => {
      renderControls(parent, items, {
        app: {} as never,
        owner: {} as never,
        guard: (callback) => callback,
        close: () => toolbar.closePluginPopover("eraser/standard", parent),
        openSubmenu: (button, title, children) => {
          const nested = toolbar.openPluginSubmenu("eraser/standard", button, title, vi.fn());
          if (nested) render(nested, children);
        },
      });
    };
    render(body, controls);
    const button = body.find("finenotes-x-chevron");
    button.dispatch("click");
    expect(toolbar.expansion.activeAnchor).toBe(button);
    const popover = toolbar.popover;
    const range = popover.find("finenotes-x-width-range");
    range.value = "2";
    range.dispatch("input");
    expect(size).toBe(48);
    expect(popover.find("finenotes-x-width-readout").text).toBe("48 px");
    expect(popover.find("finenotes-x-size-preview-eraser").style.width).toBe("96.0px");
    expect(body.findAll("finenotes-x-erasersize")[2].hasClass("is-active")).toBe(true);
    popover.find("finenotes-x-width-reset").dispatch("click");
    expect(size).toBe(24);
    popover.findAll("finenotes-x-erasersize")[0].dispatch("click");
    expect(size).toBe(10);
    expect(toolbar.popover).not.toBe(popover);
  });
  it("keeps SDK text formatting open for multiple changes and restores the same control", () => {
    const { host, toolbar } = make();
    toolbar.pluginActionAnchor = host.createEl("button");
    const body = toolbar.openPluginPopover("text/button", "Text tools", vi.fn());
    const changes = vi.fn();
    toolbar.state = { tool: "text" };
    toolbar.textTarget = null;
    toolbar.callbacks = { onTextStyle: changes };
    toolbar.buildOptions = vi.fn();
    openTextFormat(toolbar, body);
    const anchor = toolbar.expansion.activeAnchor;
    const popover = toolbar.popover;
    popover.find("is-bold")!.dispatch("click");
    popover.find("is-italic")!.dispatch("click");

    expect(changes).toHaveBeenCalledTimes(2);
    expect(toolbar.state.textStyle).toMatchObject({ bold: true, italic: true });
    expect(toolbar.popover).toBe(popover);
    expect(toolbar.buildOptions).not.toHaveBeenCalled();
    const restored = toolbar.closePopover();
    expect(toolbar.buildOptions).not.toHaveBeenCalled();
    expect(restored).toBe(anchor);
    expect(body.contains(anchor)).toBe(true);
  });
  it("restores keyboard focus to the SDK text control on Escape", () => {
    const { host, toolbar } = make();
    toolbar.pluginActionAnchor = host.createEl("button");
    const body = toolbar.openPluginPopover("text/button", "Text tools", vi.fn());
    const focus = vi.fn();
    toolbar.state = { tool: "text" };
    toolbar.textTarget = null;
    toolbar.callbacks = {};
    toolbar.disposers = [];
    toolbar.buildOptions = vi.fn();
    toolbar.installDismiss();
    openTextFormat(toolbar, body);
    const anchor = toolbar.expansion.activeAnchor;
    Object.assign(anchor, { focus });
    toolbar.popover.find("is-bold")!.dispatch("click");

    toolbar.popover.dispatch("keydown", { key: "Escape" });

    expect(focus).toHaveBeenCalledOnce();
    expect(body.contains(anchor)).toBe(true);
    expect(host.contains(body)).toBe(true);
  });
  it("hides pen tools after the ruler options close", () => {
    const { root, toolbar } = make();
    toolbar.openPopover("ruler", new FakeEl());
    toolbar.closePopover();
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-expansion-hidden")).toBe(true);
  });
  it("hides the last toolkit after More closes", () => {
    const { root, toolbar } = make();
    toolbar.optionsVisible = true;
    toolbar.stripMore = root.createDiv({ cls: "is-strip-detail" });
    toolbar.closeStripMore();
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-expansion-hidden")).toBe(true);
  });
  it("closes an SDK menu when another tool's options replace it", () => {
    const { host, toolbar } = make(),
      closed = vi.fn();
    toolbar.pluginActionAnchor = host.createEl("button");
    toolbar.openPluginPopover("example/menu", "Plugin", closed);
    toolbar.pluginActionAnchor = null;
    toolbar.openPopover("eraser-filter", new FakeEl());
    expect(closed).toHaveBeenCalledOnce();
    expect(toolbar.popoverKind).toBe("eraser-filter");
  });
  it("hides the expansion after its SDK menu closes", () => {
    const { host, root, toolbar } = make();
    toolbar.pluginActionAnchor = host.createEl("button");
    const body = toolbar.openPluginPopover("example/menu", "Plugin", vi.fn());
    toolbar.pluginActionAnchor = null;
    toolbar.closePluginPopover("example/menu", body);
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-expansion-hidden")).toBe(true);
  });
  it("hides the toolkit when drawing resumes", () => {
    vi.stubGlobal("window", globalThis);
    const { root, toolbar } = make();
    toolbar.optionsVisible = true;
    toolbar.openPopover("widths", new FakeEl());
    toolbar.dismissDrawingPopouts();
    expect(toolbar.optionsVisible).toBe(false);
    expect(root.hasClass("is-expansion-hidden")).toBe(true);
    expect(root.hasClass("is-collapsed")).toBe(false);
    expect(toolbar.popover).toBeNull();
  });
  it("closes expanded options on Escape and restores focus to their owner", () => {
    const { root, toolbar } = make();
    const host = new Element();
    const focus = vi.fn();
    toolbar.host = host;
    toolbar.disposers = [];
    toolbar.expansion.activeAnchor = { isConnected: true, focus };
    host.append(root);
    host.append(toolbar.barEl);
    toolbar.installDismiss();

    const event = root.dispatch("keydown", { key: "Escape" });

    expect(event.defaultPrevented).toBe(true);
    expect(root.hasClass("is-expansion-hidden")).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
    expect(toolbar.expansion.close).toHaveBeenCalledOnce();
  });
  it("closes expanded options on Escape while focus rests on the page body", () => {
    // Toolbar buttons never take focus, so after a click keys go to the body.
    const { root, toolbar } = make();
    const host = new Element();
    const body = new FakeEl("body");
    const focus = vi.fn();
    Object.assign(host.ownerDocument, { body });
    toolbar.host = host;
    toolbar.disposers = [];
    toolbar.expansion.activeAnchor = { isConnected: true, focus };
    host.append(root);
    host.append(toolbar.barEl);
    toolbar.installDismiss();
    const onDocumentKey = vi
      .mocked(host.ownerDocument.addEventListener)
      .mock.calls.find(([type]) => type === "keydown")![1] as (event: unknown) => void;

    onDocumentKey({ key: "Enter", target: body });
    expect(root.hasClass("is-expansion-hidden")).toBe(false);
    onDocumentKey({
      key: "Escape",
      target: body,
      preventDefault: vi.fn(),
      stopPropagation: vi.fn(),
    });

    expect(root.hasClass("is-expansion-hidden")).toBe(true);
    expect(focus).toHaveBeenCalledOnce();
    for (const dispose of toolbar.disposers) dispose();
    expect(host.ownerDocument.removeEventListener).toHaveBeenCalledWith("keydown", onDocumentKey);
  });
  it("dismisses expanded options on an outside pointer press", () => {
    const { root, toolbar } = make();
    const host = new Element();
    const outside = host.createDiv();
    toolbar.host = host;
    toolbar.disposers = [];
    host.append(root);
    host.append(toolbar.barEl);
    toolbar.installDismiss();

    outside.dispatch("pointerdown", { pointerType: "pen" });

    expect(root.hasClass("is-expansion-hidden")).toBe(true);
    expect(toolbar.expansion.close).toHaveBeenCalledOnce();
  });

  it("dismisses expanded options when a press lands outside the notebook host", () => {
    const { root, toolbar } = make();
    const host = new Element();
    const outside = new Element();
    toolbar.host = host;
    toolbar.disposers = [];
    host.append(root);
    host.append(toolbar.barEl);
    toolbar.installDismiss();
    const onDocumentPointer = vi
      .mocked(host.ownerDocument.addEventListener)
      .mock.calls.find(([type]) => type === "pointerdown")![1] as (event: unknown) => void;

    onDocumentPointer({ target: outside });

    expect(root.hasClass("is-expansion-hidden")).toBe(true);
    for (const dispose of toolbar.disposers) dispose();
    expect(host.ownerDocument.removeEventListener).toHaveBeenCalledWith(
      "pointerdown",
      onDocumentPointer,
      true,
    );
  });
});
