import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { renderControls } = await import("../../src/ui/plugin-dialog");
const { PluginHost } = await import("../../src/plugin-host/host");
const { CommandRegistry } = await import("../../src/plugin-host/commands");
const { ToolbarRegistry, uiProvider, RESERVED_TOOLBAR_ALIASES } =
  await import("../../src/plugin-host/ui");
const { pickerProvider } = await import("../../src/plugin-host/pickers");
const { mathSymbolsPlugin } = await import("../../src/plugins/math-symbols");
const { insertionPlugin } = await import("../../src/plugins/insertion");

import { type FakeWindow, fakeFloatingWindows } from "../fakes/floating-window";
import type { ToolPorts } from "../../src/plugin-host/tools";
import type { PickerPorts } from "../../src/plugin-host/pickers";
import type {
  Control,
  FloatingWindowMount,
  FloatingWindowOptions,
  PluginContext,
  PluginDefinition,
  ViewContext,
} from "../../src/sdk";

type Info = string | { cls?: string; text?: string; attr?: Record<string, string> };
class Element extends FakeEl {
  setPointerCapture = vi.fn();
  releasePointerCapture = vi.fn();
  override createEl(tag: string, info?: Info): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [key, value] of Object.entries(info.attr)) child.setAttribute(key, value);
    }
    this.append(child);
    return child;
  }
  override getBoundingClientRect() {
    return { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
  }
}

const GROUPS = [{ label: "Math", symbols: ["+", "∑"] }];

async function setup(options: { extra?: PluginDefinition[]; windows?: boolean } = {}) {
  const toolbar = new ToolbarRegistry();
  const opened: Parameters<ToolPorts["openOptions"]>[0][] = [];
  const openOptions: ToolPorts["openOptions"] = (menu) => {
    opened.push(menu);
    return { dispose: vi.fn() };
  };
  const windows: FakeWindow[] = [];
  const pickers: PickerPorts = {
    ready: () => true,
    imageSources: () => [],
    insertImage: vi.fn(),
    symbols: GROUPS,
    placeSymbol: vi.fn(async () => {}),
    practiceSymbols: vi.fn(async () => {}),
  };
  const report = vi.fn();
  const host = new PluginHost({
    definitions: [mathSymbolsPlugin(), insertionPlugin(), ...(options.extra ?? [])],
    services: {
      ui: uiProvider({
        toolbar,
        commands: new CommandRegistry({ add: vi.fn(), remove: vi.fn() }, () => null),
        dialogs: { open: () => ({ dispose: vi.fn() }) },
        notice: vi.fn(),
        openOptions,
        floatingWindows: options.windows === false ? undefined : fakeFloatingWindows(windows),
      }),
      pickers: pickerProvider(pickers),
    },
    report,
  });
  await host.start();
  host.openView("v", "document");
  return { host, toolbar, opened, windows, pickers, report };
}

function context() {
  const cleanups: (() => void)[] = [];
  return {
    app: {} as never,
    owner: {} as never,
    guard:
      <Args extends unknown[]>(callback: (...args: Args) => unknown) =>
      async (...args: Args) => {
        await callback(...args);
      },
    close: vi.fn(),
    cleanup: (cleanup: () => void) => cleanups.push(cleanup),
    dispose: () => {
      for (const cleanup of cleanups.splice(0)) cleanup();
    },
  };
}

/** Draw the toolbar menu's controls into a fresh root. */
function renderMenu(controls: readonly Control[]) {
  const root = new Element("div");
  const ctx = context();
  renderControls(root as unknown as HTMLElement, controls, ctx as never);
  return { root, ctx };
}

function control<K extends Control["kind"]>(
  items: readonly Control[],
  kind: K,
): Extract<Control, { kind: K }> {
  const found = items.find((item): item is Extract<Control, { kind: K }> => item.kind === kind);
  if (!found) throw new Error(`Missing ${kind}`);
  return found;
}

afterEach(() => vi.restoreAllMocks());

describe("math symbols plugin", () => {
  it("owns the legacy math-symbols toolbar id, no longer the insertion plugin's", async () => {
    const s = await setup();
    expect(RESERVED_TOOLBAR_ALIASES["math-symbols"]).toBe("math-symbols/button");
    const item = s.toolbar.get("math-symbols/button")!;
    expect(item).toMatchObject({
      legacyToolbarId: "math-symbols",
      label: "Math symbols",
      icon: "sigma",
      hideInPractice: true,
      showCaret: false,
    });
    expect(s.toolbar.get("insertion/math-symbols")).toBeUndefined();
    await s.host.dispose();
  });

  it("preserves symbol tap/drag and keyboard placement, cancels drags, and removes ghosts on close", async () => {
    const s = await setup();
    s.toolbar.get("math-symbols/button")!.run("v");
    const controls = s.opened.at(-1)!.controls;
    expect(controls.map((item) => item.kind)).toEqual(["mount", "action"]);
    const { root, ctx } = renderMenu(controls);
    expect(root.findAll("finenotes-x-math-symbol-heading").map((el) => el.text)).toEqual(["Math"]);
    const button = root.find("finenotes-x-math-symbol")!;
    expect(button.attrs["aria-label"]).toBe("Insert +");
    button.dispatch("click", { detail: 0 });
    await Promise.resolve();
    expect(s.pickers.placeSymbol).toHaveBeenLastCalledWith("v", "+", null);
    button.dispatch("click", { detail: 1 });
    expect(s.pickers.placeSymbol).toHaveBeenCalledTimes(1);
    button.dispatch("pointerdown", { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    button.dispatch("pointermove", { pointerId: 1, clientX: 200, clientY: 100 });
    button.dispatch("pointerup", { pointerId: 1, clientX: 200, clientY: 100 });
    expect(s.pickers.placeSymbol).toHaveBeenLastCalledWith("v", "+", { x: 200, y: 100 });
    button.dispatch("pointerdown", { pointerId: 4, button: 0, clientX: 10, clientY: 10 });
    button.dispatch("pointerup", { pointerId: 4, clientX: 12, clientY: 11 });
    expect(s.pickers.placeSymbol).toHaveBeenLastCalledWith("v", "+", null);
    button.dispatch("pointerdown", { pointerId: 2, button: 0, clientX: 10, clientY: 10 });
    button.dispatch("pointercancel", { pointerId: 2 });
    button.dispatch("pointerdown", { pointerId: 5, button: 2, clientX: 10, clientY: 10 });
    expect(root.find("finenotes-x-math-symbol-ghost")).toBeUndefined();
    expect(s.pickers.placeSymbol).toHaveBeenCalledTimes(3);
    button.dispatch("pointerdown", { pointerId: 3, button: 0, clientX: 10, clientY: 10 });
    expect(root.find("finenotes-x-math-symbol-ghost")).toBeDefined();
    ctx.dispose();
    expect(root.find("finenotes-x-math-symbol-ghost")).toBeUndefined();
    root.find("finenotes-x-math-practice")!.dispatch("click");
    await Promise.resolve();
    expect(s.pickers.practiceSymbols).toHaveBeenCalledWith("v");
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("pops the symbol table out into a window, and a second press closes it", async () => {
    const s = await setup();
    s.toolbar.get("math-symbols/button")!.run("v");
    const popOut = control(s.opened.at(-1)!.controls, "action");
    expect(popOut).toMatchObject({
      label: "Pop out symbol table",
      icon: "external-link",
      presentation: "link",
      closeOnRun: true,
    });
    await popOut.run();
    expect(s.windows).toHaveLength(1);
    const window = s.windows[0]!;
    expect(window.request).toMatchObject({
      view: "v",
      className: "finenotes-x-math-window",
      title: "Math symbols",
      label: "Math symbols",
      closeLabel: "Close math symbols",
      minimise: true,
      min: { w: 280, h: 310 },
      toolbarItem: "math-symbols/button",
    });
    expect(window.request.firstPlace!({ w: 1000, h: 800 })).toEqual({
      x: 668,
      y: 76,
      w: 310,
      h: 520,
    });
    expect(window.request.firstPlace!({ w: 200, h: 300 })).toEqual({
      x: 12,
      y: 76,
      w: 310,
      h: 310,
    });
    // The window's place lasts while the app runs.
    expect(window.request.place()).toBeNull();
    window.request.savePlace({ x: 5, y: 6, w: 300, h: 400, minimised: true });
    expect(window.request.place()).toEqual({ x: 5, y: 6, w: 300, h: 400, minimised: true });

    const symbol = window.body.find("finenotes-x-math-symbol")!;
    symbol.dispatch("pointerdown", { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
    // The drag ghost floats over the notebook, not inside the window.
    expect(window.overlay.find("finenotes-x-math-symbol-ghost")).toBeDefined();
    symbol.dispatch("pointermove", { pointerId: 1, clientX: 50, clientY: 40 });
    symbol.dispatch("pointerup", { pointerId: 1, clientX: 50, clientY: 40 });
    expect(s.pickers.placeSymbol).toHaveBeenLastCalledWith("v", "+", { x: 50, y: 40 });
    window.body.find("finenotes-x-math-practice")!.dispatch("click");
    await Promise.resolve();
    expect(s.pickers.practiceSymbols).toHaveBeenCalledWith("v");

    await popOut.run();
    expect(window.isClosed()).toBe(true);
    await popOut.run();
    expect(s.windows).toHaveLength(2);
    expect(s.windows[1]!.request.place()).toEqual({
      x: 5,
      y: 6,
      w: 300,
      h: 400,
      minimised: true,
    });
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("closes its window, and any drag ghost, when the plugin is disabled", async () => {
    const s = await setup();
    s.toolbar.get("math-symbols/button")!.run("v");
    await control(s.opened.at(-1)!.controls, "action").run();
    const window = s.windows[0]!;
    window.body
      .find("finenotes-x-math-symbol")!
      .dispatch("pointerdown", { pointerId: 1, button: 0, clientX: 0, clientY: 0 });
    expect(window.overlay.find("finenotes-x-math-symbol-ghost")).toBeDefined();
    await s.host.disable("math-symbols");
    expect(window.isClosed()).toBe(true);
    expect(window.overlay.find("finenotes-x-math-symbol-ghost")).toBeUndefined();
    expect(s.toolbar.get("math-symbols/button")).toBeUndefined();
    await s.host.enable("math-symbols");
    expect(s.toolbar.get("math-symbols/button")).toBeDefined();
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });
});

describe("ui.floatingWindow", () => {
  /** A probe plugin that hands out its context and the view it is bound to. */
  function probe(capture: (context: PluginContext, view: () => ViewContext) => void) {
    const definition: PluginDefinition = {
      manifest: {
        id: "probe",
        name: "Probe",
        version: "1.0.0",
        api: "^0.2.0",
        capabilities: ["ui"],
      },
      create: () => ({
        activate: (context) => {
          let current!: ViewContext;
          context.onView((view) => {
            current = view;
          });
          capture(context, () => current);
        },
      }),
    };
    return definition;
  }

  const OPTIONS: FloatingWindowOptions = {
    className: "finenotes-x-probe-window",
    title: "Probe",
    label: "Probe",
    place: () => null,
    savePlace: () => {},
  };

  async function probeSetup(windows = true) {
    let context!: PluginContext;
    let view!: () => ViewContext;
    const s = await setup({
      extra: [
        probe((value, current) => {
          context = value;
          view = current;
        }),
      ],
      windows,
    });
    return { ...s, ui: context.service("ui"), view: view() };
  }

  it("validates the window's options before it opens", async () => {
    const s = await probeSetup();
    // Plain records, as a plugin that ignores the types could pass.
    const open = (options: Record<string, unknown>) =>
      s.ui.floatingWindow(s.view, { ...OPTIONS, ...options } as FloatingWindowOptions, () => {});
    expect(() => open({ className: "math-window" })).toThrow(/finenotes-x-/);
    expect(() => open({ className: "finenotes-x-Bad Class" })).toThrow(/finenotes-x-/);
    expect(() => open({ title: " " })).toThrow(/title/);
    expect(() => open({ label: "x".repeat(201) })).toThrow(/title/);
    expect(() => open({ closeLabel: "" })).toThrow(/close label/);
    expect(() => open({ minimise: "yes" })).toThrow(/minimise/);
    expect(() => open({ min: { w: -1, h: 10 } })).toThrow(/minimum/);
    expect(() => open({ place: "here" })).toThrow(/callbacks/);
    expect(() => open({ closed: 1 })).toThrow(/callbacks/);
    expect(() => open({ toolbarItem: "other/button" })).toThrow();
    expect(() => s.ui.floatingWindow(s.view, OPTIONS, null as never)).toThrow(/callbacks/);
    expect(s.windows).toHaveLength(0);
    await s.host.dispose();
  });

  it("copies places both ways and drops a place that is not one", async () => {
    const s = await probeSetup();
    let place: unknown = { x: 1, y: 2, w: 300, h: 200, extra: "ignored" };
    const saved: unknown[] = [];
    s.ui.floatingWindow(
      s.view,
      {
        ...OPTIONS,
        firstPlace: () => ({ x: 0, y: 0, w: 0, h: 10 }),
        place: () => place as never,
        savePlace: (value) => saved.push(value),
      },
      () => {},
    );
    const request = s.windows[0]!.request;
    expect(request.place()).toEqual({ x: 1, y: 2, w: 300, h: 200 });
    place = { x: Number.NaN, y: 0, w: 10, h: 10 };
    expect(request.place()).toBeNull();
    expect(request.firstPlace!({ w: 100, h: 100 })).toBeUndefined();
    const sent = { x: 3, y: 4, w: 50, h: 60 };
    request.savePlace(sent);
    expect(saved).toEqual([sent]);
    expect(saved[0]).not.toBe(sent);
    await s.host.dispose();
  });

  it("runs the window's cleanups and closed callback once, however it closes", async () => {
    const s = await probeSetup();
    const cleanup = vi.fn();
    const closed = vi.fn();
    let mount: FloatingWindowMount | null = null;
    const handle = s.ui.floatingWindow(s.view, { ...OPTIONS, closed }, (lent) => {
      mount = lent;
      lent.onClose(cleanup);
    });
    // The window draws before the call returns.
    expect(mount).not.toBeNull();
    expect(handle.isOpen).toBe(true);
    mount!.close();
    handle.dispose();
    expect(handle.isOpen).toBe(false);
    expect(cleanup).toHaveBeenCalledOnce();
    expect(closed).toHaveBeenCalledOnce();

    const second = vi.fn();
    const other = s.ui.floatingWindow(s.view, OPTIONS, (lent) => lent.onClose(second));
    await s.host.disable("probe");
    expect(second).toHaveBeenCalledOnce();
    expect(other.isOpen).toBe(false);
    expect(s.windows.every((window) => window.isClosed())).toBe(true);
    await s.host.dispose();
  });

  it("is refused where the host has no floating windows", async () => {
    const s = await probeSetup(false);
    expect(() => s.ui.floatingWindow(s.view, OPTIONS, () => {})).toThrow(/floating windows/);
    await s.host.dispose();
  });
});
