import { describe, expect, it, vi } from "vitest";
import { TFile, WorkspaceLeaf } from "./fake-obsidian";
import { registerImageMenuEntry } from "../../src/view/image-menu";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");
const { DEFAULT_SETTINGS } = await import("../../src/settings");

function setup() {
  const view = new InkView(new WorkspaceLeaf({}) as never, { settings: DEFAULT_SETTINGS } as never);
  Object.assign(view, { file: new TFile("Lecture.notebook.md", 100), isProtected: () => false });
  view.registerPdfImporter(() => true, { prepare: async () => {}, insert: async () => {} });
  return view;
}

describe("SDK image/PDF source adapters", () => {
  it("preserves file and vault imports and starts them synchronously in the user gesture", () => {
    const view = setup();
    const importPdf = vi.spyOn(view, "importPdf").mockImplementation(() => {});
    expect(view.pluginImageSources(true).map((entry) => entry.label)).toEqual([
      "From files",
      "From vault",
    ]);
    view.insertPluginImage(true, "files");
    expect(importPdf).toHaveBeenLastCalledWith();
    view.insertPluginImage(true, "vault");
    expect(importPdf).toHaveBeenLastCalledWith(true);
  });

  it("keeps dynamic image contributions, but never mixes them into the PDF menu", () => {
    const view = setup();
    const run = vi.fn();
    const dispose = registerImageMenuEntry({ id: "test-scan", icon: "scan", label: "Scan", run });
    try {
      expect(view.pluginImageSources(false).map((entry) => entry.id)).toContain("test-scan");
      expect(view.pluginImageSources(true).map((entry) => entry.id)).not.toContain("test-scan");
      view.insertPluginImage(false, "test-scan");
      expect(run).toHaveBeenCalledOnce();
    } finally {
      dispose();
    }
    expect(() => view.insertPluginImage(false, "test-scan")).toThrow("Unavailable image source");
  });

  it("refuses insertion after a notebook becomes protected", () => {
    const view = setup();
    const importPdf = vi.spyOn(view, "importPdf").mockImplementation(() => {});
    Object.assign(view, { isProtected: () => true });
    view.insertPluginImage(true, "files");
    expect(importPdf).not.toHaveBeenCalled();
  });

  it("disables PDF sources and rejects retained actions when the import plugin stops", () => {
    const view = setup();
    const importPdf = vi.spyOn(view, "importPdf").mockImplementation(() => {});
    const registration = view.registerPdfImporter(() => true, {
      prepare: async () => {},
      insert: async () => {},
    });
    expect(view.pluginImageSources(true).every((entry) => entry.enabled)).toBe(true);
    registration.dispose();
    expect(view.pluginImageSources(true).every((entry) => !entry.enabled)).toBe(true);
    view.insertPluginImage(true, "files");
    expect(importPdf).not.toHaveBeenCalled();
    expect(view.pluginImageSources(false).every((entry) => entry.enabled)).toBe(true);
  });
});
