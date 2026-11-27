import { describe, expect, it, vi } from "vitest";
import { eraserProvider } from "../../src/plugin-host/eraser";
import { PluginHost } from "../../src/plugin-host/host";
import { nativeToolProvider } from "../../src/plugin-host/native-tools";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import { eraserPlugin } from "../../src/plugins/eraser";
import type {
  Control,
  EraserDabJob,
  EraserGestureJob,
  EraserService,
  EraserSnapshot,
  ViewContext,
} from "../../src/sdk";

describe("eraser service", () => {
  it("selects all three eraser modes and opens their production controls on reselect", async () => {
    const snapshot: EraserSnapshot = {
      mode: "standard",
      size: 24,
      filter: "all",
      quickSizes: [10, 24, 48],
      presets: [10, 24, 48],
      stops: [10, 24, 48],
      defaultSize: 24,
      previewScale: 2,
    };
    let active = false;
    let dab!: (job: EraserDabJob) => boolean;
    let gesture!: (job: EraserGestureJob) => void;
    const disposeDab = vi.fn();
    const disposeGesture = vi.fn();
    let controls: readonly Control[] = [];
    const toolbar = new ToolbarRegistry();
    const host = new PluginHost({
      definitions: [eraserPlugin()],
      services: {
        eraser: eraserProvider({
          registerGesture: (_view, _current, run) => {
            gesture = run;
            return { dispose: disposeGesture };
          },
          registerDab: (_view, _current, run) => {
            dab = run;
            return { dispose: disposeDab };
          },
          read: () => snapshot,
          setMode: (_view, mode) => (snapshot.mode = mode),
          setSize: (_view, size) => (snapshot.size = size),
          setFilter: (_view, filter) => (snapshot.filter = filter),
        }),
        nativeTools: nativeToolProvider({
          active: () => active,
          select: () => (active = true),
          release: () => (active = false),
        }),
        ui: uiProvider({
          toolbar,
          commands: new CommandRegistry({ add: () => {}, remove: () => {} }, () => "v"),
          dialogs: { open: () => ({ dispose: () => {} }) },
          notice: () => {},
          openOptions: (options) => {
            controls = options.controls;
            return { dispose: () => {} };
          },
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    host.openView("v", "document");
    const sweep = vi.fn(() => true);
    const job: EraserDabJob = {
      current: true,
      mode: "standard",
      first: true,
      ruled: false,
      startRuled: vi.fn(),
      sweep,
    };
    expect(dab(job)).toBe(true);
    expect(sweep).toHaveBeenCalledWith("standard");
    const commit = vi.fn();
    const gestureJob: EraserGestureJob = {
      current: true,
      phase: "up",
      reset: vi.fn(),
      dab: vi.fn(() => false),
      repaint: vi.fn(),
      commit,
      end: vi.fn(),
    };
    gesture(gestureJob);
    expect(commit).toHaveBeenCalledOnce();
    for (const [id, mode, alias] of [
      ["eraser/standard", "standard", "eraser"],
      ["eraser/stroke", "stroke", "eraser-stroke"],
      ["eraser/ruled", "ruled", "eraser-line"],
    ] as const) {
      active = false;
      controls = [];
      const button = toolbar.get(id)!;
      expect(button.legacyToolbarId).toBe(alias);
      button.run("v");
      expect(active).toBe(true);
      expect(snapshot.mode).toBe(mode);
      expect(controls).toHaveLength(0);
      button.run("v");
      expect(controls.map((control) => control.kind)).toEqual(["size-picker", "switch-menu"]);
    }
    const size = controls[0];
    const filter = controls[1];
    if (size?.kind !== "size-picker" || filter?.kind !== "switch-menu")
      throw new Error("Missing eraser controls");
    expect(size.read().quick).toEqual([10, 24, 48]);
    size.change(48);
    filter.change("pen");
    expect(snapshot.size).toBe(48);
    expect(snapshot.filter).toBe("pen");
    await host.disable("eraser");
    expect(dab(job)).toBe(false);
    expect(sweep).toHaveBeenCalledOnce();
    expect(disposeDab).toHaveBeenCalledOnce();
    gesture(gestureJob);
    expect(commit).toHaveBeenCalledOnce();
    expect(disposeGesture).toHaveBeenCalledOnce();
    expect(active).toBe(false);
    expect(toolbar.items()).toEqual([]);
    await host.dispose();
  });

  it("validates changes and view lifetimes without exposing mutable host state", async () => {
    let service!: EraserService;
    let view!: ViewContext;
    const snapshot: EraserSnapshot = {
      mode: "standard",
      size: 24,
      filter: "all",
      quickSizes: [10, 24, 48],
      presets: [10, 24, 48],
      stops: [10, 24, 48],
      defaultSize: 24,
      previewScale: 2,
    };
    const setMode = vi.fn();
    const setSize = vi.fn();
    const setFilter = vi.fn();
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "demo",
            name: "Demo",
            version: "1.0.0",
            api: "^0.1.0",
            capabilities: ["eraser"],
          },
          create: () => ({
            activate: (context) => {
              service = context.service("eraser");
              context.onView((next) => {
                view = next;
              });
            },
          }),
        },
      ],
      services: {
        eraser: eraserProvider({
          registerDab: () => ({ dispose() {} }),
          registerGesture: () => ({ dispose() {} }),
          read: () => snapshot,
          setMode,
          setSize,
          setFilter,
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "first");
    const copy = service.read(view);
    expect(copy).toEqual(snapshot);
    expect(copy.presets).not.toBe(snapshot.presets);
    service.setMode(view, "ruled");
    service.setSize(view, 48);
    service.setFilter(view, "pen");
    expect(setMode).toHaveBeenCalledWith("v", "ruled");
    expect(setSize).toHaveBeenCalledWith("v", 48);
    expect(setFilter).toHaveBeenCalledWith("v", "pen");
    expect(service.formatSize(24)).toBe("4.9 mm");
    // @ts-expect-error Runtime callers can pass an invalid mode.
    expect(() => service.setMode(view, "other")).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    expect(() => service.setSize(view, NaN)).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    // @ts-expect-error Runtime callers can pass an invalid filter.
    expect(() => service.setFilter(view, "other")).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    const old = view;
    host.changeViewDocument("v", "second");
    expect(() => service.read(old)).toThrow(expect.objectContaining({ code: "StaleContext" }));
    await host.dispose();
  });
});
