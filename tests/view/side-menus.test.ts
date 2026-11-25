import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { Toolbar } = await import("../../src/view/toolbar");
afterEach(() => vi.unstubAllGlobals());

describe("right-hand toolbar panels", () => {
  it("places a submenu left of the rail and clamps a low anchor above the bottom", () => {
    vi.stubGlobal("getComputedStyle", () => ({ flexDirection: "column" }));
    const styles = vi.fn();
    const popover = {
      getBoundingClientRect: () => ({ left: 900, right: 1120 }),
      offsetWidth: 220,
      offsetHeight: 300,
      addClass: vi.fn(),
      hasClass: () => false,
      setCssStyles: styles,
    };
    const toolbar = Object.assign(Object.create(Toolbar.prototype), {
      popover,
      host: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 600 }) },
      barEl: { getBoundingClientRect: () => ({ left: 920 }) },
    });
    toolbar.keepPopoverInside({ getBoundingClientRect: () => ({ top: 570 }) });
    expect(styles).toHaveBeenCalledWith(
      expect.objectContaining({ left: "696px", top: "290px", maxHeight: "580px" }),
    );
  });
  it("attaches nested controls to the left of their options bar", () => {
    vi.stubGlobal("getComputedStyle", () => ({ flexDirection: "column" }));
    const styles = vi.fn();
    const toolbar = Object.assign(Object.create(Toolbar.prototype), {
      popover: {
        getBoundingClientRect: () => ({ left: 0, right: 200 }),
        offsetWidth: 200,
        offsetHeight: 220,
        addClass: vi.fn(),
        hasClass: () => false,
        setCssStyles: styles,
      },
      host: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 800 }) },
      barEl: { getBoundingClientRect: () => ({ left: 920 }) },
    });
    toolbar.keepPopoverInside({
      getBoundingClientRect: () => ({ top: 100 }),
      closest: () => ({ getBoundingClientRect: () => ({ left: 840 }) }),
    });
    expect(styles).toHaveBeenCalledWith(expect.objectContaining({ left: "636px", top: "100px" }));
  });
  it("hides open options when drawing resumes", () => {
    vi.stubGlobal("window", globalThis);
    const toolbar = Object.assign(Object.create(Toolbar.prototype), {
      optionsVisible: true,
      expansionParents: [],
      expansion: { isOpen: true, close: vi.fn() },
      optionsEl: { hasClass: () => true, toggleClass: vi.fn(), removeClass: vi.fn() },
      applyPosition: vi.fn(),
      popover: {},
      stripMore: {},
      closePopover: vi.fn(),
      closeStripMore: vi.fn(),
    });
    toolbar.dismissDrawingPopouts();
    expect(toolbar.optionsVisible).toBe(false);
    expect(toolbar.expansion.close).toHaveBeenCalledOnce();
    expect(toolbar.closePopover).toHaveBeenCalledOnce();
    expect(toolbar.closeStripMore).toHaveBeenCalledOnce();
  });
});

describe("custom submenu actions", () => {
  it("runs a migrated action from its existing layout id and unregisters it", () => {
    const run = vi.fn();
    const button = { dataset: {}, remove: vi.fn() };
    let invoke: ((anchor: HTMLElement) => void) | undefined;
    let items = [
      {
        id: "page-bookmarks/button",
        legacyToolbarId: "bookmark-page",
        icon: "bookmark",
        label: "Toggle page bookmark",
      },
    ];
    const toolbar = Object.assign(Object.create(Toolbar.prototype), {
      barEl: {},
      callbacks: { pluginItems: () => items, onPluginItem: run },
      itemButtons: new Map(),
      toolButtons: new Map(),
      foldable: [{ button }],
      beyondWriting: [],
      foldButton: vi.fn(
        (
          _parent: unknown,
          _rank: number,
          _icon: string,
          _label: string,
          handler: typeof invoke,
        ) => {
          invoke = handler;
          return button;
        },
      ),
      setToolbarItems: vi.fn(),
      closeAllExpansions: vi.fn(),
      syncActive: vi.fn(),
    });
    toolbar.buildPluginItems();
    expect(toolbar.itemButtons.get("bookmark-page")).toBe(button);
    const anchor = {} as HTMLElement;
    invoke!(anchor);
    expect(run).toHaveBeenCalledWith("page-bookmarks/button");
    expect(toolbar.pluginActionAnchor).toBeNull();
    items = [];
    toolbar.refreshPluginItems();
    expect(toolbar.closeAllExpansions).toHaveBeenCalledOnce();
    expect(button.remove).toHaveBeenCalledOnce();
    expect(toolbar.itemButtons.has("bookmark-page")).toBe(false);
    expect(toolbar.foldable).toHaveLength(0);
  });

  it("runs a stored action from its own submenu button and toggles the submenu closed", () => {
    interface MenuNode {
      click?: () => void;
      children: MenuNode[];
      querySelector(): { childElementCount: number };
      addClass: ReturnType<typeof vi.fn>;
      removeClass: ReturnType<typeof vi.fn>;
      setAttribute: ReturnType<typeof vi.fn>;
      toggleClass: ReturnType<typeof vi.fn>;
      createEl(tag: string, options: unknown): MenuNode;
      createDiv(): MenuNode;
      addEventListener(event: string, handler: () => void): void;
    }
    const nodes: MenuNode[] = [];
    const make = (): MenuNode => ({
      children: [],
      querySelector: () => ({ childElementCount: 1 }),
      addClass: vi.fn(),
      removeClass: vi.fn(),
      setAttribute: vi.fn(),
      toggleClass: vi.fn(),
      createEl: (_tag: string, _options: unknown) => {
        const child = make();
        nodes.push(child);
        return child;
      },
      createDiv: () => make(),
      addEventListener: (event: string, handler: () => void) => {
        if (event === "click") nodes.at(-1)!.click = handler;
      },
    });
    const source = { disabled: false, hasClass: () => true, click: vi.fn() };
    const run = vi.fn(),
      anchor = make(),
      body = make();
    const toolbar = Object.assign(Object.create(Toolbar.prototype), {
      stripItems: [{ id: "pen", visible: true, group: "strip", container: "sub" }],
      itemButtons: new Map([["pen", source]]),
      foldable: [{ button: source, run }],
      closePopover: vi.fn(),
      openPopover: vi.fn(() => body),
      keepPopoverInside: vi.fn(),
    });
    const choice = {
      id: "submenu",
      key: "sub",
      name: "Drawing",
      icon: "palette",
      visible: true,
      group: "strip",
    };
    toolbar.toggleCustomSubmenu(choice, anchor);
    expect(anchor.setAttribute).toHaveBeenCalledWith("aria-expanded", "true");
    nodes[0].click?.();
    expect(run).toHaveBeenCalledWith(nodes[0]);
    expect(source.click).not.toHaveBeenCalled();
    toolbar.popoverKind = "submenu-sub";
    toolbar.popoverTrigger = anchor;
    toolbar.toggleCustomSubmenu(choice, anchor);
    expect(toolbar.openPopover).toHaveBeenCalledTimes(1);
    expect(toolbar.closePopover).toHaveBeenCalledTimes(2);
    toolbar.toggleCustomSubmenu(choice, make());
    expect(toolbar.openPopover).toHaveBeenCalledTimes(2);
  });
});
