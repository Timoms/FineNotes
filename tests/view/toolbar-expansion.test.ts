import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { ToolbarExpansion } from "../../src/view/toolbar-expansion";

const keyboard = vi.hoisted(() => ({ height: 0 }));
vi.mock("../../src/view/keyboard", () => ({ keyboardHeight: () => keyboard.height }));

interface Rect {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
}

function rect(left: number, top: number, width: number, height: number): Rect {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

interface FakeView {
  getComputedStyle: (element: Element) => Element;
  innerHeight?: number;
  setInterval?: typeof window.setInterval;
  clearInterval?: typeof window.clearInterval;
  requestAnimationFrame?: (callback: () => void) => void;
  visualViewport?: {
    offsetLeft: number;
    offsetTop: number;
    width: number;
    height: number;
    addEventListener: (type: string, listener: () => void) => void;
    removeEventListener: (type: string, listener: () => void) => void;
  };
}

/** The document every element of one test belongs to. */
class FakeDocument {
  activeElement: Element | null = null;
  body?: Element;
  defaultView?: FakeView;
  statusBar: Element | null = null;
  querySelector(selector: string): Element | null {
    return selector === ".status-bar" ? this.statusBar : null;
  }
}

let doc = new FakeDocument();

/**
 * Just enough of an Obsidian `HTMLElement` for the expansion. Its computed
 * style is the element itself (`getComputedStyle: (element) => element`),
 * and an element without a rect of its own measures as its first child, as a
 * wrapper hugging the control it holds does.
 */
class Element {
  parentElement: Element | null = null;
  children: Element[] = [];
  classes = new Set<string>();
  attributes = new Map<string, string>();
  listeners = new Map<string, EventListenerOrEventListenerObject>();
  style: Record<string, string> = {};
  id = "";
  scrollHeight = 100;
  clientHeight = 100;
  scrollTop = 0;
  rect: Rect | null = null;
  /** The width the element measures while its width is `min-content`. */
  minContentWidth: number | null = null;
  display = "block";
  flexDirection = "row";
  flexWrap = "nowrap";
  borderLeftWidth = "0px";
  overflowX = "visible";
  overflowY = "visible";
  ownerDocument = doc;
  focus = vi.fn((_options?: FocusOptions) => {
    this.ownerDocument.activeElement = this;
  });

  constructor(cls = "") {
    for (const name of cls.split(" ")) if (name) this.classes.add(name);
  }

  get isConnected(): boolean {
    return this.parentElement !== null;
  }

  get nextElementSibling(): Element | null {
    const siblings = this.parentElement?.children ?? [];
    return siblings[siblings.indexOf(this) + 1] ?? null;
  }

  append(...children: Element[]): void {
    for (const child of children) this.insertBefore(child, null);
  }

  createDiv(info: { cls: string }): Element {
    const child = new Element(info.cls);
    this.append(child);
    return child;
  }

  insertBefore(child: Element, before: Element | null): void {
    child.remove();
    const index = before ? this.children.indexOf(before) : this.children.length;
    if (index < 0) throw new Error("Missing child");
    child.parentElement = this;
    this.children.splice(index, 0, child);
  }

  /** Taking an element out of the document blurs it, as browsers do. */
  remove(): void {
    const focused = this.ownerDocument.activeElement;
    if (focused && this.contains(focused)) this.ownerDocument.activeElement = null;
    const parent = this.parentElement;
    if (parent) parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }

  contains(node: Element): boolean {
    for (let at: Element | null = node; at; at = at.parentElement) if (at === this) return true;
    return false;
  }

  closest(selector: string): Element | null {
    const cls = selector.replace(/^\./, "");
    if (this.classes.has(cls)) return this;
    return this.parentElement?.closest(selector) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    this.listeners.set(type, listener);
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void {
    if (this.listeners.get(type) === listener) this.listeners.delete(type);
  }

  dispatch(type: string, event: object): void {
    const listener = this.listeners.get(type);
    if (typeof listener === "function") listener(event as Event);
  }

  addClass(...names: string[]): void {
    for (const name of names) this.classes.add(name);
  }

  removeClass(...names: string[]): void {
    for (const name of names) this.classes.delete(name);
  }

  toggleClass(name: string, on: boolean): void {
    if (on) this.classes.add(name);
    else this.classes.delete(name);
  }

  hasClass(name: string): boolean {
    return this.classes.has(name);
  }

  setCssStyles(styles: Record<string, string>): void {
    Object.assign(this.style, styles);
  }

  setCssProps(props: Record<string, string>): void {
    Object.assign(this.style, props);
  }

  getBoundingClientRect(): Rect {
    const own = this.rect ?? this.children[0]?.getBoundingClientRect() ?? rect(0, 0, 0, 0);
    if (this.style.width === "min-content" && this.minContentWidth !== null) {
      return rect(own.left, own.top, this.minContentWidth, own.height);
    }
    const width = Number.parseFloat(this.style.width ?? "");
    return Number.isFinite(width) ? rect(own.left, own.top, width, own.height) : own;
  }
}

/** A bar (or a group pill on one) holding three controls, and a panel to expand. */
function setup(grouped: boolean) {
  doc = new FakeDocument();
  const host = new Element();
  host.rect = rect(0, 0, 800, 600);
  const lane = new Element();
  const group = grouped ? new Element() : lane;
  const before = new Element();
  const button = new Element();
  const after = new Element();
  before.rect = rect(0, 20, 40, 40);
  button.rect = rect(50, 20, 40, 40);
  after.rect = rect(100, 20, 40, 40);
  const panel = new Element();
  panel.rect = rect(0, 0, 280, 100);
  host.append(lane);
  if (grouped) lane.append(group);
  group.append(before, button, after);
  host.append(panel);
  const expansion = new ToolbarExpansion(
    host as unknown as HTMLElement,
    panel as unknown as HTMLElement,
  );
  const open = (control: Element = button) => expansion.open(control as unknown as HTMLElement);
  return { host, lane, group, button, before, after, panel, expansion, open };
}

/** A view whose computed style of an element is the element itself. */
function styledView(extra: Partial<FakeView> = {}): FakeView {
  const view: FakeView = { getComputedStyle: (element) => element, ...extra };
  doc.defaultView = view;
  return view;
}

describe("toolbar expansion", () => {
  it.each([false, true])(
    "attaches to the item and restores its position (grouped: %s)",
    (grouped) => {
      const { host, group, button, before, after, panel, expansion, open } = setup(grouped);
      panel.setAttribute("aria-label", "Pen options");
      open();
      const wrapper = button.parentElement!;
      expect(wrapper.classes.has("finenotes-x-expansion-anchor")).toBe(true);
      expect(group.children).toEqual([before, wrapper, after]);
      expect(wrapper.children).toEqual([button, panel]);
      expect(wrapper.style.width).toBe("40px");
      expect(button.classes.has("finenotes-x-expansion-tab")).toBe(true);
      expect(button.attributes.get("aria-expanded")).toBe("true");
      expect(button.attributes.get("aria-controls")).toBe(panel.id);
      // Named by its control, with no label of its own for Obsidian to show
      // as a tooltip over the whole panel.
      expect(panel.attributes.get("aria-labelledby")).toBe(button.id);
      expect(panel.attributes.has("aria-label")).toBe(false);
      expect(host.listeners.size).toBe(1);
      expansion.close();
      expect(group.children).toEqual([before, button, after]);
      expect(panel.parentElement).toBe(host);
      expect(button.classes.has("finenotes-x-expansion-tab")).toBe(false);
      expect(button.attributes.get("aria-expanded")).toBe("false");
      expect(button.attributes.has("aria-controls")).toBe(false);
      expect(host.listeners.size).toBe(0);
    },
  );

  it("keeps keyboard focus on the control while wrapping and unwrapping it", () => {
    const { button, expansion, open } = setup(true);
    button.focus();
    open();
    expect(doc.activeElement).toBe(button);
    expect(button.focus).toHaveBeenLastCalledWith({ preventScroll: true });
    expansion.close();
    expect(doc.activeElement).toBe(button);
    expect(button.focus).toHaveBeenCalledTimes(3);
  });

  it("lines the panel up with the control's start edge so the tab runs into it", () => {
    const { button, panel, open } = setup(false);
    open();
    const wrapper = button.parentElement!;
    expect(wrapper.classes.has("is-expanding-down")).toBe(true);
    expect(wrapper.style["--finenotes-x-expansion-gap"]).toBe("4px");
    expect(panel.style.left).toBe("-2px");
    expect(wrapper.classes.has("is-tab-start")).toBe(true);
    expect(wrapper.classes.has("is-tab-end")).toBe(false);
  });

  it("centres a panel too narrow for a shoulder beside the tab under its control", () => {
    const { button, panel, open } = setup(false);
    panel.rect = rect(0, 0, 60, 100);
    open();
    const wrapper = button.parentElement!;
    expect(panel.style.left).toBe("-10px");
    expect(wrapper.classes.has("is-tab-start")).toBe(true);
    expect(wrapper.classes.has("is-tab-end")).toBe(true);
  });

  it("expands upward when there is insufficient room below", () => {
    const { button, panel, expansion, open } = setup(false);
    button.rect = rect(50, 550, 40, 40);
    open();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxHeight).toBe("538px");
    button.rect = rect(50, 20, 40, 40);
    expansion.place();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
    expect(panel.style.maxHeight).toBe("528px");
  });

  it("measures its gap and room from the toolbar holding the control", () => {
    const { lane, button, panel, open } = setup(false);
    lane.addClass("finenotes-x-toolbar");
    lane.rect = rect(0, 10, 800, 64);
    open();
    expect(button.parentElement?.style["--finenotes-x-expansion-gap"]).toBe("14px");
    expect(panel.style.maxHeight).toBe("518px");
  });

  it("stops above Obsidian's status bar where it covers the view", () => {
    const { button, panel, open } = setup(false);
    const statusBar = new Element();
    statusBar.rect = rect(500, 560, 300, 40);
    doc.statusBar = statusBar;
    button.rect = rect(50, 300, 40, 40);
    open();
    expect(panel.style.maxHeight).toBe("208px");
  });

  it("keeps a panel inside the right edge without moving the anchor", () => {
    const { button, panel, open } = setup(false);
    button.rect = rect(750, 20, 40, 40);
    open();
    const wrapper = button.parentElement!;
    expect(wrapper.style.width).toBe("40px");
    expect(panel.style.left).toBe("-238px");
    expect(wrapper.classes.has("is-tab-start")).toBe(false);
    expect(wrapper.classes.has("is-tab-end")).toBe(true);
  });

  it("moves a nudged panel on until the corner beside its tab can round", () => {
    const { button, panel, open } = setup(false);
    // Lined up, the panel would end at 808: past the edge (792) by 16px,
    // which would leave a 16px shoulder, too short for a 20px corner.
    button.rect = rect(530, 20, 40, 40);
    open();
    const wrapper = button.parentElement!;
    expect(panel.style.left).toBe("-22px");
    expect(wrapper.classes.has("is-tab-start")).toBe(false);
    expect(wrapper.classes.has("is-tab-end")).toBe(false);
  });

  it("grows to fit content that cannot shrink, up to the room it has", () => {
    const { panel, open } = setup(false);
    panel.minContentWidth = 400;
    open();
    expect(panel.style.width).toBe("400px");
    expect(panel.style.maxWidth).toBe("784px");
    panel.minContentWidth = 900;
    open();
    expect(panel.style.width).toBe("784px");
  });

  it("expands sideways from a vertical rail, away from the near edge", () => {
    const { lane, button, panel, open } = setup(false);
    styledView();
    lane.addClass("finenotes-x-toolbar");
    lane.flexDirection = "column";
    lane.rect = rect(740, 100, 60, 400);
    button.rect = rect(750, 200, 40, 40);
    open();
    const wrapper = button.parentElement!;
    expect(wrapper.classes.has("is-vertical-expansion")).toBe(true);
    expect(wrapper.classes.has("is-expanding-left")).toBe(true);
    expect(wrapper.style["--finenotes-x-expansion-gap"]).toBe("10px");
    expect(panel.style.maxWidth).toBe("732px");
    expect(panel.style.maxHeight).toBe("584px");
    expect(panel.style.top).toBe("-2px");
    expect(wrapper.classes.has("is-tab-start")).toBe(true);
  });

  it("keeps a sidebar expansion inside its scrolling container", () => {
    const { group, button, panel, open } = setup(false);
    styledView();
    group.rect = rect(0, 100, 220, 300);
    group.overflowX = "hidden";
    group.overflowY = "auto";
    button.rect = rect(180, 350, 40, 40);
    panel.rect = rect(0, 0, 180, 100);
    open();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxWidth).toBe("204px");
    expect(panel.style.left).toBe("-148px");
    expect(panel.style.maxHeight).toBe("238px");
  });

  it("refits to the visual viewport when the on-screen keyboard opens", () => {
    const { button, panel, expansion, open } = setup(false);
    const listeners = new Map<string, () => void>();
    const viewport = {
      offsetLeft: 0,
      offsetTop: 0,
      width: 800,
      height: 600,
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    styledView({ visualViewport: viewport });
    button.rect = rect(50, 300, 40, 40);
    open();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
    viewport.height = 380;
    listeners.get("resize")!();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxHeight).toBe("288px");
    expansion.close();
    expect(listeners.size).toBe(0);
  });

  it("uses the visual viewport's offset and size after zooming", () => {
    const { button, panel, expansion, open } = setup(false);
    const listeners = new Map<string, () => void>();
    const viewport = {
      offsetLeft: 200,
      offsetTop: 100,
      width: 300,
      height: 250,
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    styledView({ visualViewport: viewport });
    button.rect = rect(460, 290, 40, 40);
    panel.rect = rect(0, 0, 200, 100);
    open();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxHeight).toBe("178px");
    expect(panel.style.maxWidth).toBe("284px");
    expect(panel.style.left).toBe("-168px");

    viewport.offsetTop = 260;
    listeners.get("scroll")!();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
    expect(panel.style.maxHeight).toBe("168px");
    expansion.close();
    expect(listeners.size).toBe(0);
  });

  it("follows Obsidian's keyboard height while a menu field is focused and until it closes", () => {
    vi.useFakeTimers();
    try {
      const { button, panel, expansion, open } = setup(false);
      styledView({
        innerHeight: 600,
        setInterval: globalThis.setInterval as typeof window.setInterval,
        clearInterval: globalThis.clearInterval as typeof window.clearInterval,
      });
      doc.body = new Element();
      button.rect = rect(50, 300, 40, 40);
      open();
      panel.dispatch("focusin", { target: { matches: () => true } });
      keyboard.height = 220;
      vi.advanceTimersByTime(250);
      expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
      expect(panel.style.maxHeight).toBe("288px");

      panel.dispatch("focusout", { relatedTarget: null });
      keyboard.height = 0;
      vi.advanceTimersByTime(250);
      expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
      expect(panel.style.maxHeight).toBe("248px");
      expect(vi.getTimerCount()).toBe(0);
      expansion.close();
      expect(panel.listeners.size).toBe(0);
    } finally {
      keyboard.height = 0;
      vi.useRealTimers();
    }
  });

  it("stops following the keyboard if the expansion closes while typing", () => {
    vi.useFakeTimers();
    try {
      const { panel, expansion, open } = setup(false);
      styledView({
        innerHeight: 600,
        setInterval: globalThis.setInterval as typeof window.setInterval,
        clearInterval: globalThis.clearInterval as typeof window.clearInterval,
      });
      doc.body = new Element();
      open();
      panel.dispatch("focusin", { target: { matches: () => true } });
      expect(vi.getTimerCount()).toBe(1);
      expansion.close();
      expect(vi.getTimerCount()).toBe(0);
      expect(panel.listeners.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("repositions after content is added and disconnects its observer", () => {
    let notify = () => {};
    const disconnect = vi.fn();
    class Observer {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe(): void {}
      disconnect = disconnect;
    }
    vi.stubGlobal("MutationObserver", Observer);
    try {
      const { button, panel, expansion, open } = setup(false);
      button.rect = rect(50, 450, 40, 40);
      panel.scrollHeight = 0;
      open();
      expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
      panel.scrollHeight = 200;
      notify();
      expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
      expansion.close();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("restores the first item when another item opens", () => {
    const { group, button, after, panel, expansion, open } = setup(true);
    open();
    open(after);
    expect(button.parentElement).toBe(group);
    expect(after.parentElement?.children).toEqual([after, panel]);
    expect(button.attributes.get("aria-expanded")).toBe("false");
    expansion.close();
    expansion.close();
    expect(after.parentElement).toBe(group);
  });

  it("does not restore an item that was unregistered while open", () => {
    const { host, button, panel, expansion, open } = setup(false);
    open();
    button.remove();
    expansion.close();
    expect(button.parentElement).toBeNull();
    expect(panel.parentElement).toBe(host);
    expect(host.listeners.size).toBe(0);
  });
});

/**
 * A panel holding a wrapping row of four controls (three on the first line,
 * one on the second) above a row that never wraps, and a nested panel to
 * open from them.
 */
function nested() {
  const { host, panel: owner } = setup(false);
  owner.addClass("finenotes-x-options");
  owner.rect = rect(0, 100, 300, 300);
  const grid = new Element();
  grid.display = "flex";
  grid.flexWrap = "wrap";
  const cells = [0, 1, 2, 3].map((index) => {
    const cell = new Element();
    cell.rect = rect(10 + (index % 3) * 50, 110 + Math.floor(index / 3) * 50, 40, 40);
    return cell;
  });
  grid.append(...cells);
  const row = new Element();
  row.display = "flex";
  const inRow = new Element();
  inRow.rect = rect(10, 220, 40, 40);
  row.append(inRow);
  const footer = new Element();
  owner.append(grid, row, footer);
  const panel = new Element();
  panel.rect = rect(0, 160, 300, 200);
  panel.borderLeftWidth = "1px";
  host.append(panel);
  const frames: Array<() => void> = [];
  styledView({ requestAnimationFrame: (callback) => frames.push(callback) });
  const expansion = new ToolbarExpansion(
    host as unknown as HTMLElement,
    panel as unknown as HTMLElement,
  );
  const open = (control: Element) => expansion.open(control as unknown as HTMLElement);
  const nextFrame = () => frames.splice(0).forEach((frame) => frame());
  return { host, owner, grid, cells, row, inRow, footer, panel, expansion, open, nextFrame };
}

describe("nested toolbar expansion", () => {
  it("opens inline after the last control on its line in a wrapping row", () => {
    const { host, grid, cells, panel, expansion, open } = nested();
    open(cells[0]!);
    expect(grid.children).toEqual([cells[0], cells[1], cells[2], panel, cells[3]]);
    expect(panel.classes.has("is-inline-expansion")).toBe(true);
    expect(cells[0]!.attributes.get("aria-expanded")).toBe("true");
    expect(panel.attributes.get("aria-labelledby")).toBe(cells[0]!.id);
    // The bridge from the control to the well, inside the well's border.
    expect(panel.style["--finenotes-x-tab-left"]).toBe("9px");
    expect(panel.style["--finenotes-x-tab-width"]).toBe("40px");
    expect(panel.style["--finenotes-x-tab-gap"]).toBe("10px");
    expect(panel.classes.has("is-tab-start")).toBe(false);
    expansion.close();
    expect(grid.children).toEqual(cells);
    expect(panel.parentElement).toBe(host);
    expect(panel.classes.has("is-inline-expansion")).toBe(false);
  });

  it("opens inline below a row that never wraps", () => {
    const { owner, grid, row, inRow, footer, panel, open } = nested();
    open(inRow);
    expect(owner.children).toEqual([grid, row, panel, footer]);
  });

  it("scrolls the control and its well into view inside the owning panel", () => {
    const { owner, cells, panel, open, nextFrame } = nested();
    owner.overflowY = "auto";
    owner.scrollHeight = 900;
    owner.clientHeight = 300;
    panel.rect = rect(0, 160, 300, 120);
    open(cells[0]!);
    nextFrame();
    expect(owner.scrollTop).toBe(0);

    panel.rect = rect(0, 160, 300, 600);
    open(cells[3]!);
    nextFrame();
    // Too tall to show whole: the control stays at the top, joined to its well.
    expect(owner.scrollTop).toBe(52);
  });
});

/**
 * What only the stylesheet can get wrong, each seen in Obsidian: a panel
 * laid out inside the bar (a broad, shallow strip), a toolbar's name shown as
 * a tooltip over its panels, and plugin settings painted in the app's theme
 * rather than the notebook's.
 */
describe("styles.css's expansion contract", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8").replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  /** The declarations of the rule written for exactly `selector`, whitespace collapsed. */
  const rule = (selector: string): string => {
    const collapse = (text: string) => text.replace(/\s+/g, " ").trim();
    for (const block of css.split("}")) {
      const [head, body] = block.split("{");
      if (body !== undefined && collapse(head!) === selector) return collapse(body);
    }
    throw new Error(`No rule for ${selector}`);
  };

  it("floats a bar's panel out of the bar beside its control", () => {
    const panel = ":is(.is-tool-expansion, .is-plugin-expansion)";
    expect(
      rule(`.finenotes-x-view .finenotes-x-expansion-anchor > .finenotes-x-options${panel}`),
    ).toContain("position: absolute;");
    const beyond = {
      down: "top",
      up: "bottom",
      right: "left",
      left: "right",
    };
    for (const [direction, edge] of Object.entries(beyond)) {
      expect(
        rule(
          `.finenotes-x-view .finenotes-x-expansion-anchor.is-expanding-${direction} > .finenotes-x-options${panel}`,
        ),
      ).toContain(`${edge}: calc(100% + var(--finenotes-x-expansion-gap, 0px));`);
    }
  });

  it("keeps toolbars' names off Obsidian's tooltips but not their controls'", () => {
    const containers = ':is([role="toolbar"], [role="group"])';
    expect(rule(`.finenotes-x-view ${containers}`)).toContain("--no-tooltip: true;");
    expect(
      rule(`.finenotes-x-view ${containers} [aria-label]:not([role="toolbar"], [role="group"])`),
    ).toContain("--no-tooltip: false;");
  });

  it("derives plugin setting rows from the notebook's theme", () => {
    const themed = rule(
      ".finenotes-x-view:is(.theme-dark, .theme-light), .finenotes-x-themed-menu:is(.theme-dark, .theme-light)",
    );
    expect(themed).toContain("--setting-items-background: var(--background-primary-alt);");
    expect(themed).toContain("--setting-item-name-color: var(--text-normal);");
  });
});
