import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { EditingActionsRegistry } from "../../src/plugin-host/editing-actions";
import { PluginHost } from "../../src/plugin-host/host";
import { nativeToolProvider } from "../../src/plugin-host/native-tools";
import { shapeProvider } from "../../src/plugin-host/shape";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import { shapePlugin } from "../../src/plugins/shape";
import type {
  Control,
  EditingState,
  ShapeChange,
  ShapePresetJob,
  ShapeService,
  ShapeSnapshot,
  ViewContext,
} from "../../src/sdk";

function snapshot(): ShapeSnapshot {
  return {
    mode: "rect",
    color: "#000000",
    style: {},
    tableSize: { rows: 3, cols: 3 },
    tableMax: { rows: 8, cols: 8 },
    tableHeader: false,
    extraColors: ["#000000"],
    recentColors: [],
    notebookColors: ["#1971c2"],
    canPickFromPage: true,
  };
}

function control(controls: readonly Control[], id: string): Control {
  const found = controls.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Missing control ${id}`);
  return found;
}

describe("production shape plugin", () => {
  it("owns the shape tool and exposes all shape, table, color and style controls", async () => {
    const state = snapshot();
    const changes: ShapeChange[] = [];
    let active = false;
    let preset!: (job: ShapePresetJob) => void;
    const disposePreset = vi.fn();
    let controls: readonly Control[] = [];
    let pagePick: ((color: string | null) => void) | undefined;
    const toolbar = new ToolbarRegistry();
    const editingActions = new EditingActionsRegistry();
    const host = new PluginHost({
      definitions: [shapePlugin()],
      services: {
        shape: shapeProvider({
          registerPreset: (_view, _current, run) => {
            preset = run;
            return { dispose: disposePreset };
          },
          read: () => state,
          change: (_view, change) => {
            changes.push(change);
            switch (change.kind) {
              case "mode":
                state.mode = change.value;
                break;
              case "color":
                state.color = change.value;
                break;
              case "style":
                state.style = change.value;
                break;
              case "table-size":
                state.tableSize = change.value;
                state.mode = "table";
                break;
              case "table-header":
                state.tableHeader = change.value;
            }
          },
          pickColor: (_view, done) => {
            pagePick = done;
          },
        }),
        nativeTools: nativeToolProvider({
          active: () => active,
          select: () => {
            active = true;
          },
          release: () => {
            active = false;
          },
        }),
        ui: uiProvider({
          toolbar,
          editingActions,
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
    const selection: EditingState = {
      kind: "shape-style",
      fillable: true,
      fill: "soft",
      dash: "dot",
      roundable: true,
      rounded: true,
      headed: true,
      headStart: false,
      headEnd: true,
      headFilled: true,
    };
    const operations = [
      "fill-none",
      "fill-soft",
      "fill-solid",
      "line-solid",
      "line-dash",
      "line-dot",
      "corners-square",
      "corners",
      "head-start",
      "head-end",
      "head-filled",
    ];
    const applyStyle = vi.fn();
    const handlers = Object.fromEntries(operations.map((operation) => [operation, applyStyle]));
    let current = true;
    const selected = editingActions.actions("v", selection, handlers, () => current)!;
    expect(selected.map((action) => action.id)).toEqual(operations);
    expect(selected.filter((action) => action.checked).map((action) => action.id)).toEqual([
      "fill-soft",
      "line-dot",
      "corners",
      "head-end",
      "head-filled",
    ]);
    selected[3]?.run?.();
    current = false;
    selected[4]?.run?.();
    expect(applyStyle).toHaveBeenCalledOnce();
    const startPreset = vi.fn();
    const job: ShapePresetJob = {
      current: true,
      phase: "down",
      mode: "rect",
      start: startPreset,
      move: vi.fn(),
      finish: vi.fn(),
    };
    preset(job);
    expect(startPreset).toHaveBeenCalledOnce();
    const button = toolbar.get("shape/button")!;
    expect(button.legacyToolbarId).toBe("shape");
    expect(button.hideInPractice).toBe(true);
    button.run("v");
    expect(active).toBe(true);
    expect(controls).toEqual([]);
    button.run("v");

    const types = control(controls, "types");
    const color = control(controls, "color");
    const style = control(controls, "style");
    if (types.kind !== "shape-presets" || color.kind !== "color-picker" || style.kind !== "submenu")
      throw new Error("Missing shape controls");
    expect(types.groups.map((group) => group.map((choice) => choice.id))).toEqual([
      ["rect", "ellipse", "triangle", "diamond", "roundrect", "star"],
      ["line", "arrow"],
      ["table"],
    ]);
    types.change("arrow");
    expect(state.mode).toBe("arrow");
    const grid = control(types.tableOptions, "table-size");
    const tableOptions = control(types.tableOptions, "table-options");
    if (grid.kind !== "grid-size" || tableOptions.kind !== "group")
      throw new Error("Missing table controls");
    expect([grid.rows, grid.columns]).toEqual([8, 8]);
    grid.change({ rows: 4, cols: 6 });
    const header = control(tableOptions.children, "table-header");
    if (header.kind !== "toggle") throw new Error("Missing table header");
    header.change(true);
    expect(state).toMatchObject({
      mode: "table",
      tableSize: { rows: 4, cols: 6 },
      tableHeader: true,
    });
    color.change("#ABC", true);
    color.pickFromPage?.();
    pagePick?.("#FED");
    expect(changes).toContainEqual({ kind: "color", value: "#aabbcc", remember: true });
    expect(changes).toContainEqual({ kind: "color", value: "#ffeedd", remember: true });

    const fill = control(style.children, "fill");
    const line = control(style.children, "line");
    const corners = control(style.children, "corners");
    const start = control(style.children, "head-start");
    const end = control(style.children, "head-end");
    if (
      fill.kind !== "shape-style-choices" ||
      line.kind !== "shape-style-choices" ||
      corners.kind !== "group" ||
      start.kind !== "shape-style-choices" ||
      end.kind !== "shape-style-choices"
    )
      throw new Error("Missing shape style controls");
    const round = control(corners.children, "round");
    if (round.kind !== "toggle") throw new Error("Missing rounded-corners switch");
    fill.change("soft");
    line.change("dash");
    round.change(true);
    start.change("filled");
    end.change("none");
    expect(state.style).toEqual({
      fill: "soft",
      dash: "dash",
      round: true,
      heads: { start: "filled" },
    });
    expect(style.shapeGraphic?.().style).toEqual(state.style);
    current = true;
    await host.disable("shape");
    selected[4]?.run?.();
    expect(applyStyle).toHaveBeenCalledOnce();
    expect(editingActions.actions("v", selection, handlers, () => true)).toBeNull();
    preset(job);
    expect(startPreset).toHaveBeenCalledOnce();
    expect(disposePreset).toHaveBeenCalledOnce();
    expect(active).toBe(false);
    expect(toolbar.items()).toEqual([]);
    await host.dispose();
  });

  it("validates mutations, copies snapshots and ignores a picker result after a view changes", async () => {
    let service!: ShapeService;
    let view!: ViewContext;
    let done: ((color: string | null) => void) | undefined;
    const state = snapshot();
    const change = vi.fn();
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "demo",
            name: "Demo",
            version: "1.0.0",
            api: "^0.2.0",
            capabilities: ["shape"],
          },
          create: () => ({
            activate: (context) => {
              service = context.service("shape");
              context.onView((next) => {
                view = next;
              });
            },
          }),
        },
      ],
      services: {
        shape: shapeProvider({
          registerPreset: () => ({ dispose() {} }),
          read: () => state,
          change,
          pickColor: (_view, callback) => {
            done = callback;
          },
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "first");
    const copy = service.read(view);
    copy.tableSize.rows = 7;
    expect(state.tableSize.rows).toBe(3);
    expect(copy.notebookColors).not.toBe(state.notebookColors);
    expect(() => service.change(view, { kind: "table-size", value: { rows: 9, cols: 1 } })).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    // @ts-expect-error Runtime callers can pass an invalid shape mode.
    expect(() => service.change(view, { kind: "mode", value: "auto" })).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    expect(() =>
      // @ts-expect-error Runtime callers can pass an invalid arrowhead.
      service.change(view, { kind: "style", value: { heads: { end: "other" } } }),
    ).toThrow(expect.objectContaining({ code: "InvalidInput" }));
    service.pickColorFromPage(view);
    const old = view;
    host.changeViewDocument("v", "second");
    done?.("#ffffff");
    expect(change).not.toHaveBeenCalled();
    expect(() => service.read(old)).toThrow(expect.objectContaining({ code: "StaleContext" }));
    await host.dispose();
  });
});
