import { describe, expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { rulerProvider } from "../../src/plugin-host/ruler";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import { rulerPlugin } from "../../src/plugins/ruler";
import type {
  Control,
  PluginDefinition,
  RulerService,
  RulerSnapshot,
  RulerPointerContext,
  RulerPointerRoute,
  RulerPointerHandler,
  ViewContext,
} from "../../src/sdk";

describe("ruler service", () => {
  it("isolates snapshots and validates changes against the current view", async () => {
    let service!: RulerService;
    let view!: ViewContext;
    const snapshot: RulerSnapshot = {
      visible: false,
      settings: { kind: "ruler", theme: "clear", unit: "cm", degreeSnap: 15, scale: 1 },
    };
    const setVisible = vi.fn();
    const configure = vi.fn();
    const definition: PluginDefinition = {
      manifest: {
        id: "demo",
        name: "Demo",
        version: "1.0.0",
        api: "^0.1.0",
        capabilities: ["ruler"],
      },
      create: () => ({
        activate: (context) => {
          service = context.service("ruler");
          context.onView((bound) => {
            view = bound;
          });
        },
      }),
    };
    const host = new PluginHost({
      definitions: [definition],
      services: {
        ruler: rulerProvider({
          registerPointer: () => ({ dispose() {} }),
          read: () => snapshot,
          setVisible,
          configure,
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "document");
    const old = view;
    const result = service.read(view);
    result.settings.scale = 3;
    expect(snapshot.settings.scale).toBe(1);
    service.setVisible(view, true);
    expect(setVisible).toHaveBeenCalledWith("v", true);
    service.configure(view, { ...result.settings, kind: "triangle" });
    expect(configure).toHaveBeenCalledWith("v", { ...result.settings, kind: "triangle" });
    expect(() => service.configure(view, { ...result.settings, scale: 5 })).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    expect(configure).toHaveBeenCalledTimes(1);
    host.changeViewDocument("v", "other");
    expect(setVisible).toHaveBeenCalledTimes(1);
    expect(() => service.setVisible(old, false)).toThrow(
      expect.objectContaining({ code: "StaleContext" }),
    );
    service.configure(view, { ...result.settings, kind: "protractor" });
    expect(configure).toHaveBeenLastCalledWith("v", {
      ...result.settings,
      kind: "protractor",
    });
    host.closeView("v");
    expect(setVisible).toHaveBeenLastCalledWith("v", false);
    expect(setVisible).toHaveBeenCalledTimes(2);
    await host.dispose();
  });

  it("keeps an enabled instrument across documents and hides it on plugin disable", async () => {
    let view!: ViewContext;
    let service!: RulerService;
    let visible = false;
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "demo",
            name: "Demo",
            version: "1.0.0",
            api: "^0.1.0",
            capabilities: ["ruler"],
          },
          create: () => ({
            activate: (context) => {
              service = context.service("ruler");
              context.onView((next) => {
                view = next;
              });
            },
          }),
        },
      ],
      services: {
        ruler: rulerProvider({
          registerPointer: () => ({ dispose() {} }),
          read: () => ({
            visible,
            settings: { kind: "ruler", theme: "clear", unit: "cm", degreeSnap: 15, scale: 1 },
          }),
          setVisible: (_id, next) => (visible = next),
          configure: () => {},
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "first");
    service.setVisible(view, true);
    host.changeViewDocument("v", "second");
    expect(visible).toBe(true);
    await host.disable("demo");
    expect(visible).toBe(false);
    expect(host.liveResourceCount()).toBe(0);
    await host.dispose();
  });
});

describe("production ruler plugin", () => {
  it("preserves the ruler controls and cleans up its instrument and menu", async () => {
    let snapshot: RulerSnapshot = {
      visible: false,
      settings: { kind: "ruler", theme: "clear", unit: "cm", degreeSnap: 15, scale: 1.5 },
    };
    const toolbar = new ToolbarRegistry();
    const commands = new CommandRegistry({ add: () => {}, remove: () => {} }, () => "v");
    let controls: readonly Control[] = [];
    let handler!: RulerPointerHandler;
    const route = (context: RulerPointerContext): RulerPointerRoute => handler.start(context);
    const disposePointer = vi.fn();
    let menuDisposed = false;
    const host = new PluginHost({
      definitions: [rulerPlugin()],
      services: {
        ruler: rulerProvider({
          registerPointer: (_view, _current, choose) => {
            handler = choose;
            return { dispose: disposePointer };
          },
          read: () => snapshot,
          setVisible: (_view, visible) => (snapshot = { ...snapshot, visible }),
          configure: (_view, settings) => (snapshot = { ...snapshot, settings }),
        }),
        ui: uiProvider({
          toolbar,
          commands,
          dialogs: { open: () => ({ dispose: () => {} }) },
          notice: () => {},
          openOptions: (options) => {
            controls = options.controls;
            return { dispose: () => (menuDisposed = true) };
          },
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    host.openView("v", "document");
    expect(route({ hit: true, inkTool: true, active: false })).toBe("drag");
    expect(route({ hit: false, inkTool: true, active: false })).toBe("guide");
    expect(route({ hit: false, inkTool: false, active: false })).toBe("free");
    expect(route({ hit: false, inkTool: false, active: true })).toBe("drag");
    handler.toggle();
    expect(snapshot.visible).toBe(true);
    handler.toggle();
    expect(snapshot.visible).toBe(false);
    const item = toolbar.get("ruler/button")!;
    expect(item.legacyToolbarId).toBe("ruler");
    expect(item.hideInPractice).toBe(true);
    expect(item.hasOptions).toBe(true);
    item.run("v");
    expect(snapshot.visible).toBe(true);
    expect(item.isActive?.("v")).toBe(true);
    expect(controls).toHaveLength(0);
    item.run("v");
    const [hide, kind, theme, unit, hint, snap] = controls;
    if (
      hide?.kind !== "action" ||
      kind?.kind !== "choice-cards" ||
      theme?.kind !== "select" ||
      unit?.kind !== "select" ||
      hint?.kind !== "note" ||
      snap?.kind !== "select"
    )
      throw new Error("Missing ruler controls");
    expect(kind.choices.map((choice) => choice.label)).toEqual(["Straight", "Triangle", "Degrees"]);
    expect(theme.choices.map((choice) => choice.id)).toEqual(["clear", "light", "dark", "school"]);
    expect(unit.choices.map((choice) => choice.id)).toEqual(["cm", "inch"]);
    expect(snap.choices.map((choice) => choice.id)).toEqual(["off", "5", "15", "30", "45"]);
    expect(hint.text).toBe("Pinch to resize. Triangle markings use centimetres.");
    kind.change("triangle");
    theme.change("dark");
    unit.change("inch");
    snap.change("45");
    expect(snapshot.settings).toEqual({
      kind: "triangle",
      theme: "dark",
      unit: "inch",
      degreeSnap: 45,
      scale: 1.5,
    });
    expect(hide.closeOnRun).toBe(true);
    hide.run();
    expect(snapshot.visible).toBe(false);
    handler.toggle();
    expect(snapshot.visible).toBe(true);
    await host.disable("ruler");
    handler.toggle();
    expect(route({ hit: true, inkTool: true, active: false })).toBe("free");
    const findObstruction = vi.fn(() => 0);
    const stopBefore = vi.fn();
    handler.move({
      dragging: false,
      guided: false,
      zooming: false,
      dragRuler: vi.fn(),
      findObstruction,
      stopBefore,
    });
    expect(findObstruction).not.toHaveBeenCalled();
    expect(stopBefore).not.toHaveBeenCalled();
    const obstructed = vi.fn(() => true);
    const useLast = vi.fn();
    handler.finish({ guided: false, obstructed, useLast });
    expect(obstructed).not.toHaveBeenCalled();
    expect(useLast).not.toHaveBeenCalled();
    const pan = vi.fn();
    const transform = vi.fn();
    const saveSettings = vi.fn();
    handler.touch({ phase: "pan", pan, transform, saveSettings });
    expect(pan).not.toHaveBeenCalled();
    expect(disposePointer).toHaveBeenCalledOnce();
    expect(snapshot.visible).toBe(false);
    expect(menuDisposed).toBe(true);
    expect(toolbar.get("ruler/button")).toBeUndefined();
  });
});
