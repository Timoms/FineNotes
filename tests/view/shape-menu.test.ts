import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { Toolbar } = await import("../../src/view/toolbar");
const { InkView } = await import("../../src/view/ink-view");

describe("SDK shape state adapter", () => {
  it("discards an unfinished shape preview when its plugin stops", () => {
    const cancelPluginShape = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype), {
      shapePreset: null,
      surface: { cancelPluginShape },
    });
    const registration = view.registerShapePreset(
      () => true,
      () => {},
    );
    registration.dispose();
    registration.dispose();
    expect(cancelPluginShape).toHaveBeenCalledOnce();
  });

  it("keeps shape and table preferences in the existing toolbar state", () => {
    const state = {
      tool: "shape",
      color: "#000000",
      size: 3,
      pressureEnabled: false,
      shapeMode: "rect",
      recentColors: [],
    };
    const callbacks = {
      notebookColors: () => ["#123456"],
      onShapeColorChange: vi.fn(),
      onShapeStyleChange: vi.fn(),
      onTableHeaderChange: vi.fn(),
      onRecentColors: vi.fn(),
      onPickFromPage: vi.fn(),
    };
    const bar = Object.assign(Object.create(Toolbar.prototype), {
      state,
      callbacks,
      palette: ["#000000", "#123456"],
      syncActive: vi.fn(),
    }) as InstanceType<typeof Toolbar>;

    expect(bar.readPluginShape()).toMatchObject({
      mode: "rect",
      tableSize: { rows: 3, cols: 3 },
      tableMax: { rows: 8, cols: 8 },
      notebookColors: ["#123456"],
      canPickFromPage: true,
    });
    bar.changePluginShape({ kind: "mode", value: "arrow" });
    bar.changePluginShape({ kind: "color", value: "#123456", remember: true });
    bar.changePluginShape({
      kind: "style",
      value: { fill: "soft", dash: "dot", heads: {} },
    });
    bar.changePluginShape({ kind: "table-size", value: { rows: 4, cols: 6 } });
    bar.changePluginShape({ kind: "table-header", value: true });
    expect(state).toMatchObject({
      shapeMode: "table",
      shapeColor: "#123456",
      shapeStyle: { fill: "soft", dash: "dot", heads: {} },
      tableSize: { rows: 4, cols: 6 },
      tableHeader: true,
      recentColors: ["#123456"],
    });
    expect(callbacks.onShapeColorChange).toHaveBeenCalledWith("#123456");
    expect(callbacks.onShapeStyleChange).toHaveBeenCalledWith({
      fill: "soft",
      dash: "dot",
      heads: {},
    });
    expect(callbacks.onTableHeaderChange).toHaveBeenCalledWith(true);
    expect(callbacks.onRecentColors).toHaveBeenCalledWith(["#123456"]);
    const done = vi.fn();
    bar.pickPluginShapeColor(done);
    expect(callbacks.onPickFromPage).toHaveBeenCalledWith(done);
  });
});
