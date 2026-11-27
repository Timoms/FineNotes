import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");

describe("SDK eraser adapter", () => {
  it("discards the active eraser preview when its binding stops", () => {
    const cancelPluginEraser = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype), {
      eraserDab: null,
      surface: { cancelPluginEraser },
    });
    const registration = view.registerEraserDab(
      () => true,
      () => true,
    );
    registration.dispose();
    registration.dispose();
    expect(cancelPluginEraser).toHaveBeenCalledOnce();
  });

  it("preserves settings and size scaling without editing a notebook", () => {
    const toolState = { tool: "pen", eraserMode: "stroke", eraserSize: 24, eraserFilter: "all" };
    const saveEraser = vi.fn();
    const saveEraserFilter = vi.fn();
    const requestSave = vi.fn();
    const toolbar = { syncActive: vi.fn(), setState: vi.fn() };
    const view = Object.assign(Object.create(InkView.prototype), {
      toolState,
      surface: { sizePreviewScales: () => ({ pen: 1, eraser: 2 }) },
      toolbar,
      plugin: { saveEraser, saveEraserFilter },
      requestSave,
    });

    expect(view.readPluginEraser()).toMatchObject({
      mode: "stroke",
      size: 24,
      filter: "all",
      quickSizes: [10, 24, 48],
      defaultSize: 24,
      previewScale: 2,
    });
    view.setPluginEraserMode("ruled");
    view.setPluginEraserSize(1000);
    view.setPluginEraserFilter("highlighter");
    expect(toolState).toMatchObject({
      eraserMode: "ruled",
      eraserSize: 120,
      eraserFilter: "highlighter",
    });
    expect(saveEraser).toHaveBeenLastCalledWith("ruled", 120);
    expect(saveEraserFilter).toHaveBeenCalledWith("highlighter");
    toolState.tool = "eraser";
    view.setPluginEraserMode("standard");
    expect(toolbar.setState).toHaveBeenCalledWith(toolState);
    expect(requestSave).not.toHaveBeenCalled();
  });
});
