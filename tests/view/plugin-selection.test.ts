import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");

describe("SDK selection adapter", () => {
  it("discards an unfinished selection when its plugin stops", () => {
    const cancelPluginSelection = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype), {
      selectionGesture: null,
      surface: { cancelPluginSelection },
    });
    const registration = view.registerSelectionGesture(() => true, {
      gesture: () => {},
      finish: () => {},
      start: () => null,
      move: () => {},
      tap: () => {},
      collect: () => {},
      edit: () => {},
      transform: () => {},
      commit: () => {},
      copy: () => false,
    });
    registration.dispose();
    registration.dispose();
    expect(cancelPluginSelection).toHaveBeenCalledOnce();
  });

  it("does not reactivate disabled tools from the Pencil menu", () => {
    const enabled = new Set(["selection/button", "ruler/button"]);
    const setTool = vi.fn();
    const toggleRuler = vi.fn(() => true);
    const view = Object.assign(Object.create(InkView.prototype), {
      toolState: { tool: "pen", penType: "fountain" },
      surface: { setTool, toggleRuler },
      toolbar: { setState: vi.fn(), setRulerActive: vi.fn() },
      plugin: { pluginToolbar: { has: (id: string) => enabled.has(id) } },
      isProtected: () => false,
    });
    view.runCompanionAction("select");
    expect(setTool).toHaveBeenCalledWith("select");
    enabled.delete("selection/button");
    enabled.delete("ruler/button");
    view.runCompanionAction("select");
    view.runCompanionAction("ruler");
    expect(setTool).toHaveBeenCalledTimes(1);
    expect(toggleRuler).not.toHaveBeenCalled();
  });

  it("uses the existing tool state, filter and settings without editing a notebook", () => {
    const toolState = {
      tool: "pen",
      penType: "fountain",
      lassoMode: "freehand",
      lassoFilter: { images: false },
    };
    const surface = { setTool: vi.fn(), refreshLassoChrome: vi.fn() };
    const toolbar = { setState: vi.fn(), syncActive: vi.fn() };
    const saveLasso = vi.fn();
    const requestSave = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype), {
      toolState,
      surface,
      toolbar,
      plugin: { saveLasso, pluginToolbar: { has: () => true } },
      requestSave,
    });

    expect(view.readPluginSelectionMode()).toBe("freehand");
    expect(view.isPluginNativeToolActive("select")).toBe(false);
    view.selectPluginNativeTool("select");
    expect(surface.setTool).toHaveBeenCalledWith("select");
    expect(toolbar.setState).toHaveBeenCalledWith(toolState);
    expect(view.isPluginNativeToolActive("select")).toBe(true);
    view.setPluginSelectionMode("rect");
    expect(toolState.lassoMode).toBe("rect");
    expect(saveLasso).toHaveBeenCalledWith("rect", expect.objectContaining({ images: false }));
    expect(surface.refreshLassoChrome).toHaveBeenCalledOnce();
    expect(toolbar.syncActive).toHaveBeenCalledOnce();
    expect(requestSave).not.toHaveBeenCalled();
    view.releasePluginNativeTool("select");
    expect(surface.setTool).toHaveBeenLastCalledWith("pen");
    expect(view.isPluginNativeToolActive("select")).toBe(false);
    view.releasePluginNativeTool("select");
    expect(surface.setTool).toHaveBeenCalledTimes(2);
    toolState.penType = "highlighter";
    view.selectPluginNativeTool("laser");
    expect(view.isPluginNativeToolActive("laser")).toBe(true);
    view.releasePluginNativeTool("laser");
    expect(surface.setTool).toHaveBeenLastCalledWith("highlighter");
  });

  it("does not reactivate the pen when its owner has been disabled", () => {
    const enabled = new Set(["selection/button", "laser/button"]);
    const surface = { setTool: vi.fn() };
    const toolState = { tool: "pen", penType: "highlighter" };
    const view = Object.assign(Object.create(InkView.prototype), {
      toolState,
      surface,
      toolbar: { setState: vi.fn() },
      plugin: { pluginToolbar: { has: (id: string) => enabled.has(id) } },
    });

    view.releasePluginNativeTool("pen");
    expect(surface.setTool).toHaveBeenLastCalledWith("select");
    enabled.delete("selection/button");
    view.releasePluginNativeTool("select");
    expect(surface.setTool).toHaveBeenLastCalledWith("laser");
    expect(toolState.tool).toBe("laser");
  });
});
