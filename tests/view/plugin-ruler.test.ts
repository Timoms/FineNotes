import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");

describe("SDK ruler adapter", () => {
  it("cancels an unfinished drag only when the active binding is disposed", () => {
    const cancelPluginRulerPointer = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype), {
      surface: { cancelPluginRulerPointer },
    });
    const first = view.registerRulerPointer(() => true, {
      start: () => "drag",
      move: () => {},
      finish: () => {},
    });
    const second = view.registerRulerPointer(() => true, {
      start: () => "guide",
      move: () => {},
      finish: () => {},
    });
    first.dispose();
    expect(cancelPluginRulerPointer).not.toHaveBeenCalled();
    second.dispose();
    second.dispose();
    expect(cancelPluginRulerPointer).toHaveBeenCalledOnce();
  });

  it("uses the existing instrument and settings persistence without editing a notebook", () => {
    let visible = false;
    let settings = { kind: "ruler", theme: "clear", unit: "cm", degreeSnap: 15, scale: 1.5 };
    const surface = {
      get rulerVisible() {
        return visible;
      },
      get rulerSettings() {
        return { ...settings };
      },
      toggleRuler: vi.fn(() => (visible = !visible)),
      setRulerSettings: vi.fn((next) => (settings = next)),
    };
    const setRulerActive = vi.fn();
    const saveRulerSettings = vi.fn();
    const requestSave = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype), {
      surface,
      toolbar: { setRulerActive },
      plugin: { saveRulerSettings },
      requestSave,
    });
    expect(view.readPluginRuler()).toEqual({ visible: false, settings });
    view.setPluginRulerVisible(true);
    view.setPluginRulerVisible(true);
    expect(surface.toggleRuler).toHaveBeenCalledOnce();
    expect(setRulerActive).toHaveBeenLastCalledWith(true);
    const next = { ...settings, kind: "triangle", scale: 2 };
    view.configurePluginRuler(next);
    expect(surface.setRulerSettings).toHaveBeenCalledWith(next);
    expect(saveRulerSettings).toHaveBeenCalledWith(next);
    expect(requestSave).not.toHaveBeenCalled();
  });
});
