import { afterEach, describe, expect, it, vi } from "vitest";
import type { Control } from "../../src/sdk";
import { Component } from "./fake-obsidian";

const renders = vi.hoisted(() => ({
  contexts: [] as Array<{
    openSubmenu: (anchor: HTMLElement, label: string, controls: readonly Control[]) => void;
    watch: (update: () => void) => void;
    refresh: () => void;
  }>,
  failAt: 0,
}));

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/ui/plugin-dialog", () => ({
  renderControls: (
    _body: HTMLElement,
    _controls: readonly Control[],
    context: (typeof renders.contexts)[number],
  ) => {
    renders.contexts.push(context);
    if (renders.contexts.length === renders.failAt) throw new Error("render failed");
  },
}));
const { InkView } = await import("../../src/view/ink-view");

afterEach(() => {
  renders.contexts.length = 0;
  renders.failAt = 0;
  vi.restoreAllMocks();
});

describe("plugin menu mounting", () => {
  it("owns each nested menu's rendered resources until that menu closes", () => {
    const load = vi.spyOn(Component.prototype, "load");
    const unload = vi.spyOn(Component.prototype, "unload");
    const root = {} as HTMLElement;
    const child = {} as HTMLElement;
    const anchor = {} as HTMLElement;
    let closeRoot = () => {};
    let closeChild = () => {};
    const toolbar = {
      openPluginPopover: vi.fn((_id: string, _title: string, close: () => void) => {
        closeRoot = close;
        return root;
      }),
      openPluginSubmenu: vi.fn(
        (_id: string, _anchor: HTMLElement, _title: string, close: () => void) => {
          closeChild = close;
          return child;
        },
      ),
      closePluginPopover: vi.fn(),
    };
    const view = Object.assign(Object.create(InkView.prototype), {
      toolbar,
      app: {},
      pluginOptionsUpdates: new Map(),
    });
    const closed = vi.fn();
    view.openPluginOptions({
      anchor: "example/menu",
      title: "Menu",
      controls: [],
      guard: (fn: (...args: never[]) => unknown) => fn,
      closed,
    });
    const rootUpdate = vi.fn();
    const childUpdate = vi.fn();
    renders.contexts[0]!.watch(rootUpdate);
    renders.contexts[0]!.openSubmenu(anchor, "Nested", []);
    renders.contexts[1]!.watch(childUpdate);
    renders.contexts[1]!.refresh();
    expect(rootUpdate).toHaveBeenCalledOnce();
    expect(childUpdate).toHaveBeenCalledOnce();
    expect(toolbar.openPluginSubmenu).toHaveBeenCalledWith(
      "example/menu",
      anchor,
      "Nested",
      expect.any(Function),
    );
    expect(load).toHaveBeenCalledTimes(2);
    closeChild();
    renders.contexts[0]!.refresh();
    expect(rootUpdate).toHaveBeenCalledTimes(2);
    expect(childUpdate).toHaveBeenCalledOnce();
    expect(unload).toHaveBeenCalledTimes(1);
    expect(closed).not.toHaveBeenCalled();
    closeRoot();
    expect(unload).toHaveBeenCalledTimes(2);
    expect(closed).toHaveBeenCalledOnce();
  });
  it("closes and releases a child menu if rendering it fails", () => {
    const unload = vi.spyOn(Component.prototype, "unload");
    const root = {} as HTMLElement;
    const child = {} as HTMLElement;
    let closeChild = () => {};
    const toolbar = {
      openPluginPopover: vi.fn(() => root),
      openPluginSubmenu: vi.fn(
        (_id: string, _anchor: HTMLElement, _title: string, close: () => void) => {
          closeChild = close;
          return child;
        },
      ),
      closePluginPopover: vi.fn(() => closeChild()),
    };
    const view = Object.assign(Object.create(InkView.prototype), {
      toolbar,
      app: {},
      pluginOptionsUpdates: new Map(),
    });
    view.openPluginOptions({
      anchor: "example/menu",
      title: "Menu",
      controls: [],
      guard: (fn: (...args: never[]) => unknown) => fn,
      closed: vi.fn(),
    });
    renders.failAt = 2;
    expect(() => renders.contexts[0]!.openSubmenu({} as HTMLElement, "Nested", [])).toThrow(
      "render failed",
    );
    expect(toolbar.closePluginPopover).toHaveBeenCalledWith("example/menu", child);
    expect(unload).toHaveBeenCalledOnce();
  });
  it("releases the unused owner when a submenu trigger closes its open menu", () => {
    const unload = vi.spyOn(Component.prototype, "unload");
    const toolbar = {
      openPluginPopover: vi.fn(() => ({}) as HTMLElement),
      openPluginSubmenu: vi.fn(() => null),
      closePluginPopover: vi.fn(),
    };
    const view = Object.assign(Object.create(InkView.prototype), {
      toolbar,
      app: {},
      pluginOptionsUpdates: new Map(),
    });
    view.openPluginOptions({
      anchor: "example/menu",
      title: "Menu",
      controls: [],
      guard: (fn: (...args: never[]) => unknown) => fn,
      closed: vi.fn(),
    });

    renders.contexts[0]!.openSubmenu({} as HTMLElement, "Nested", []);
    expect(renders.contexts).toHaveLength(1);
    expect(unload).toHaveBeenCalledOnce();
    expect(toolbar.closePluginPopover).not.toHaveBeenCalled();
  });
  it("reports a root menu closed synchronously when the trigger toggles it", () => {
    const unload = vi.spyOn(Component.prototype, "unload");
    const closed = vi.fn();
    const toolbar = { openPluginPopover: vi.fn(() => null) };
    const view = Object.assign(Object.create(InkView.prototype), {
      toolbar,
      app: {},
      pluginOptionsUpdates: new Map(),
    });

    view.openPluginOptions({
      anchor: "example/menu",
      title: "Menu",
      controls: [],
      guard: (fn: (...args: never[]) => unknown) => fn,
      closed,
    });
    expect(unload).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();
    expect(renders.contexts).toHaveLength(0);
  });
});
