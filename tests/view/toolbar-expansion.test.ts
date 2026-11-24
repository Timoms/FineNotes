import { describe, expect, it, vi } from "vitest";
import { ToolbarExpansion } from "../../src/view/toolbar-expansion";

const keyboard = vi.hoisted(() => ({ height: 0 }));
vi.mock("../../src/view/keyboard", () => ({ keyboardHeight: () => keyboard.height }));

class Element {
  parentElement: Element | null = null;
  children: Element[] = [];
  className = "";
  classes = new Set<string>();
  attributes = new Map<string, string>();
  listeners = new Map<string, EventListenerOrEventListenerObject>();
  style: Record<string, string> = {};
  scrollHeight = 100;
  rect = { top: 0, bottom: 40, left: 0, right: 40, width: 40 };
  overflowX = "visible";
  overflowY = "visible";
  ownerDocument: {
    createElement: () => Element;
    body?: Element;
    defaultView?: {
      getComputedStyle: (element: Element) => Element;
      innerHeight?: number;
      setInterval?: typeof window.setInterval;
      clearInterval?: typeof window.clearInterval;
      visualViewport?: {
        offsetLeft: number;
        offsetTop: number;
        width: number;
        height: number;
        addEventListener: (type: string, listener: () => void) => void;
        removeEventListener: (type: string, listener: () => void) => void;
      };
    };
  } = { createElement: () => new Element() };

  get isConnected(): boolean {
    return this.parentElement !== null;
  }

  append(...children: Element[]): void {
    for (const child of children) {
      child.remove();
      child.parentElement = this;
      this.children.push(child);
    }
  }

  createDiv(info: { cls: string }): Element {
    const child = new Element();
    child.className = info.cls;
    this.append(child);
    return child;
  }

  insertBefore(child: Element, before: Element): void {
    child.remove();
    const index = this.children.indexOf(before);
    if (index < 0) throw new Error("Missing child");
    child.parentElement = this;
    this.children.splice(index, 0, child);
  }

  remove(): void {
    const parent = this.parentElement;
    if (parent) parent.children.splice(parent.children.indexOf(this), 1);
    this.parentElement = null;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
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

  getBoundingClientRect(): typeof this.rect {
    return this.rect;
  }

  closest(): null {
    return null;
  }
}

function setup(grouped: boolean) {
  const host = new Element();
  host.rect = { top: 0, bottom: 600, left: 0, right: 800, width: 800 };
  const lane = new Element();
  const group = grouped ? new Element() : lane;
  const before = new Element();
  const button = new Element();
  const after = new Element();
  const panel = new Element();
  host.append(lane);
  if (grouped) lane.append(group);
  group.append(before, button, after);
  host.append(panel);
  const expansion = new ToolbarExpansion(
    host as unknown as HTMLElement,
    panel as unknown as HTMLElement,
  );
  return { host, group, button, before, after, panel, expansion };
}

describe("toolbar expansion", () => {
  it.each([false, true])(
    "attaches to the item and restores its position (grouped: %s)",
    (grouped) => {
      const { host, group, button, before, after, panel, expansion } = setup(grouped);
      expansion.open(button as unknown as HTMLElement);
      const wrapper = button.parentElement!;
      expect(group.children).toEqual([before, wrapper, after]);
      expect(wrapper.children).toEqual([button, panel]);
      expect(button.attributes.get("aria-expanded")).toBe("true");
      expect(host.listeners.size).toBe(1);
      expansion.close();
      expect(group.children).toEqual([before, button, after]);
      expect(panel.parentElement).toBe(host);
      expect(button.attributes.get("aria-expanded")).toBe("false");
      expect(host.listeners.size).toBe(0);
    },
  );

  it("expands upward when there is insufficient room below", () => {
    const { button, panel, expansion } = setup(false);
    button.rect = { top: 550, bottom: 590, left: 50, right: 90, width: 40 };
    expansion.open(button as unknown as HTMLElement);
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxHeight).toBe("542px");
    button.rect = { top: 20, bottom: 60, left: 50, right: 90, width: 40 };
    expansion.place();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
    expect(panel.style.maxHeight).toBe("532px");
  });

  it("keeps a panel inside the right edge without moving the anchor", () => {
    const { button, panel, expansion } = setup(false);
    button.rect = { top: 20, bottom: 60, left: 750, right: 790, width: 40 };
    panel.rect = { top: 60, bottom: 160, left: 750, right: 1030, width: 280 };
    expansion.open(button as unknown as HTMLElement);
    expect(button.parentElement?.style.width).toBe("40px");
    expect(panel.style.left).toBe("-238px");
  });

  it("keeps a sidebar expansion inside its scrolling container", () => {
    const { group, button, panel, expansion } = setup(false);
    group.rect = { top: 100, bottom: 400, left: 0, right: 220, width: 220 };
    group.overflowX = "hidden";
    group.overflowY = "auto";
    button.ownerDocument.defaultView = { getComputedStyle: (element) => element };
    button.rect = { top: 350, bottom: 390, left: 180, right: 220, width: 40 };
    panel.rect = { top: 390, bottom: 490, left: 180, right: 360, width: 180 };
    expansion.open(button as unknown as HTMLElement);
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxWidth).toBe("204px");
    expect(panel.style.left).toBe("-148px");
    expect(panel.style.maxHeight).toBe("242px");
  });

  it("refits to the visual viewport when the on-screen keyboard opens", () => {
    const { button, panel, expansion } = setup(false);
    const listeners = new Map<string, () => void>();
    const viewport = {
      offsetLeft: 0,
      offsetTop: 0,
      width: 800,
      height: 600,
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    button.ownerDocument.defaultView = {
      getComputedStyle: (element) => element,
      visualViewport: viewport,
    };
    button.rect = { top: 300, bottom: 340, left: 50, right: 90, width: 40 };
    expansion.open(button as unknown as HTMLElement);
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
    viewport.height = 380;
    listeners.get("resize")!();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxHeight).toBe("292px");
    expansion.close();
    expect(listeners.size).toBe(0);
  });

  it("uses the visual viewport's offset and size after zooming", () => {
    const { button, panel, expansion } = setup(false);
    const listeners = new Map<string, () => void>();
    const viewport = {
      offsetLeft: 200,
      offsetTop: 100,
      width: 300,
      height: 250,
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    };
    button.ownerDocument.defaultView = {
      getComputedStyle: (element) => element,
      visualViewport: viewport,
    };
    button.rect = { top: 290, bottom: 330, left: 460, right: 500, width: 40 };
    panel.rect = { top: 330, bottom: 430, left: 460, right: 660, width: 200 };
    expansion.open(button as unknown as HTMLElement);
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
    expect(panel.style.maxHeight).toBe("182px");
    expect(panel.style.maxWidth).toBe("284px");
    expect(panel.style.left).toBe("-168px");

    viewport.offsetTop = 260;
    listeners.get("scroll")!();
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
    expect(panel.style.maxHeight).toBe("172px");
    expansion.close();
    expect(listeners.size).toBe(0);
  });

  it("follows Obsidian's keyboard height while a menu field is focused and until it closes", () => {
    vi.useFakeTimers();
    try {
      const { button, panel, expansion } = setup(false);
      const view = {
        getComputedStyle: (element: Element) => element,
        innerHeight: 600,
        setInterval: globalThis.setInterval as typeof window.setInterval,
        clearInterval: globalThis.clearInterval as typeof window.clearInterval,
      };
      button.ownerDocument.body = new Element();
      button.ownerDocument.defaultView = view;
      panel.ownerDocument = button.ownerDocument;
      button.rect = { top: 300, bottom: 340, left: 50, right: 90, width: 40 };
      expansion.open(button as unknown as HTMLElement);
      panel.dispatch("focusin", { target: { matches: () => true } });
      keyboard.height = 220;
      vi.advanceTimersByTime(250);
      expect(button.parentElement?.classes.has("is-expanding-up")).toBe(true);
      expect(panel.style.maxHeight).toBe("292px");

      panel.dispatch("focusout", { relatedTarget: null });
      keyboard.height = 0;
      vi.advanceTimersByTime(250);
      expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
      expect(panel.style.maxHeight).toBe("252px");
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
      const { button, panel, expansion } = setup(false);
      button.ownerDocument.body = new Element();
      button.ownerDocument.defaultView = {
        getComputedStyle: (element) => element,
        innerHeight: 600,
        setInterval: globalThis.setInterval as typeof window.setInterval,
        clearInterval: globalThis.clearInterval as typeof window.clearInterval,
      };
      panel.ownerDocument = button.ownerDocument;
      expansion.open(button as unknown as HTMLElement);
      panel.dispatch("focusin", { target: { matches: () => true } });
      expect(vi.getTimerCount()).toBe(1);
      expansion.close();
      expect(vi.getTimerCount()).toBe(0);
      expect(panel.listeners.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("allows nested panels to grow while respecting their parent's horizontal bounds", () => {
    const { group, button, panel, expansion } = setup(false);
    group.classes.add("finenotes-x-options");
    group.rect = { top: 0, bottom: 100, left: 0, right: 300, width: 300 };
    group.overflowX = "auto";
    group.overflowY = "auto";
    button.ownerDocument.defaultView = { getComputedStyle: (element) => element };
    button.rect = { top: 60, bottom: 100, left: 80, right: 120, width: 40 };
    panel.scrollHeight = 200;
    expansion.open(button as unknown as HTMLElement);
    expect(button.parentElement?.classes.has("is-expanding-up")).toBe(false);
    expect(panel.style.maxHeight).toBe("492px");
    expect(panel.style.maxWidth).toBe("284px");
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
      const { button, panel, expansion } = setup(false);
      button.rect = { top: 450, bottom: 490, left: 50, right: 90, width: 40 };
      panel.scrollHeight = 0;
      expansion.open(button as unknown as HTMLElement);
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
    const { group, button, after, panel, expansion } = setup(true);
    expansion.open(button as unknown as HTMLElement);
    expansion.open(after as unknown as HTMLElement);
    expect(button.parentElement).toBe(group);
    expect(after.parentElement?.children).toEqual([after, panel]);
    expect(button.attributes.get("aria-expanded")).toBe("false");
    expansion.close();
    expansion.close();
    expect(after.parentElement).toBe(group);
  });

  it("does not restore an item that was unregistered while open", () => {
    const { host, button, panel, expansion } = setup(false);
    expansion.open(button as unknown as HTMLElement);
    button.remove();
    expansion.close();
    expect(button.parentElement).toBeNull();
    expect(panel.parentElement).toBe(host);
    expect(host.listeners.size).toBe(0);
  });
});
