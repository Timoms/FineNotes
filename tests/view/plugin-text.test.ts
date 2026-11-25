import { describe, expect, it, vi } from "vitest";
import { emptyDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import type { Command } from "../../src/model/commands";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");
const { InkSurface } = await import("../../src/view/ink-surface");

describe("text editing and SDK options", () => {
  it("commits size previews as one undoable edit and restores the original notebook content", () => {
    const doc = emptyDocument();
    const page = doc.pages[0]!;
    page.textBoxes.push({
      id: "text",
      x: 10,
      y: 20,
      w: 200,
      text: "Keep my content",
      color: "#123456",
      fontSize: 22,
    });
    const original = JSON.stringify(doc);
    const history = new History();
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      callbacks: {},
      textSizePreview: null,
      textTargetView: () => ({ pageId: page.id, id: "text" }),
      liveTextBox: () => page.textBoxes[0],
      syncTextBoxes: vi.fn(),
      changed: vi.fn(),
      pushTextCommand: (_key: string, command: Command) => history.push(doc, command),
    }) as InstanceType<typeof InkSurface>;
    surface.previewTextSize(80);
    surface.previewTextSize(100);
    expect(history.canUndo()).toBe(false);
    surface.applyTextStyle({ fontSize: 48 });
    expect(page.textBoxes[0]!.fontSize).toBe(48);
    history.undo(doc);
    expect(history.canUndo()).toBe(false);
    expect(JSON.stringify(doc)).toBe(original);
    history.redo(doc);
    expect(page.textBoxes[0]!.fontSize).toBe(48);
    surface.previewTextSize(72);
    surface.previewTextSize(null);
    expect(page.textBoxes[0]!.fontSize).toBe(48);
  });

  it("opens options for a new target without changing tools, refreshes after undo, and closes on release", () => {
    let hasTextTarget = false;
    const showOptions = vi.fn();
    const refresh = vi.fn();
    const updates = new Map<string, () => void>();
    const toolbar = {
      get hasTextTarget() {
        return hasTextTarget;
      },
      setTextTarget: (style: unknown) => {
        hasTextTarget = style !== null;
      },
      pluginOptionsAnchor: vi.fn(() => ({})),
      closePluginPopover: vi.fn(),
    };
    const view = Object.assign(Object.create(InkView.prototype), {
      toolbar,
      pluginView: "v",
      toolState: { tool: "pen" },
      pluginOptionsUpdates: updates,
      plugin: { pluginToolbar: { get: () => ({ showOptions }) } },
    });
    view.updatePluginTextTarget({ color: "#123456", fontSize: 22 });
    expect(showOptions).toHaveBeenCalledExactlyOnceWith("v");
    expect(view.toolState.tool).toBe("pen");
    updates.set("text/button", refresh);
    view.updatePluginTextTarget({ color: "#abcdef", fontSize: 30 });
    expect(refresh).toHaveBeenCalledOnce();
    expect(showOptions).toHaveBeenCalledTimes(1);
    view.updatePluginTextTarget(null);
    expect(toolbar.closePluginPopover).toHaveBeenCalledExactlyOnceWith("text/button");
  });
});
