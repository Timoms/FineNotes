import { describe, expect, it, vi } from "vitest";
import { blankPage, emptyDocument, type InkDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import type { Command } from "../../src/model/commands";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");

function setup(doc: InkDocument) {
  const history = new History();
  const surface = {
    document: doc,
    currentPage: 0,
    applyCommand: (command: Command) => history.push(doc, command),
    goToPage: vi.fn(),
  };
  const view = Object.assign(Object.create(InkView.prototype), {
    doc,
    surface,
    file: { path: "Fixture.notebook.md" },
    plugin: { settings: { stickerFolder: "Stickers" } },
    pluginPageHandles: new WeakMap(),
    pluginPageCount: 0,
    isProtected: () => false,
    requestSave: vi.fn(),
    rememberTemplate: vi.fn(),
    pluginPreview: vi.fn(() => "data:image/png;base64,AAAA"),
    loadRecentTemplates: () => [
      {
        kind: "squared",
        spacing: 37,
        color: "#123456",
        paperColor: "#abcabc",
        margins: { top: 21, right: 12, bottom: 11, left: 10 },
      },
    ],
  }) as InstanceType<typeof InkView>;
  return { view, history, surface };
}

describe("production picker host editing", () => {
  it("preserves complete recent templates, the target page identity and exact undo/redo after reordering", () => {
    const doc = emptyDocument();
    doc.pages.push(blankPage(doc.pages[0]!.id, { width: 900, height: 1100 }));
    const { view, history, surface } = setup(doc);
    const snapshot = view.pluginPageAt("v", 1, 1)!;
    const beforeRead = JSON.stringify(doc);
    const picker = view.pluginTemplateChoices("v", 1, snapshot.id);
    expect(JSON.stringify(doc)).toBe(beforeRead);
    const recent =
      picker.choices.find((choice) => choice.description?.includes("Custom")) ??
      picker.choices.at(-1)!;
    doc.pages.reverse();
    const before = JSON.stringify(doc);
    picker.add(recent.id, "after");
    const inserted = doc.pages[1]!;
    expect(inserted.geometry).toEqual({ width: 900, height: 1100 });
    expect(inserted.backdrop).toMatchObject({
      kind: "squared",
      spacing: 37,
      color: "#123456",
      paperColor: "#abcabc",
      margins: { top: 21 },
    });
    expect(surface.goToPage).toHaveBeenLastCalledWith(1, true);
    history.undo(doc);
    expect(JSON.stringify(doc)).toBe(before);
    history.redo(doc);
    expect(doc.pages[1]).toEqual(inserted);
  });

  it("keeps cover design/color previews and title recolouring undoable without changing other notebook content", () => {
    const doc = emptyDocument();
    const page = doc.pages[0]!;
    page.backdrop = { kind: "cover-band", paperColor: "#123456" };
    page.textBoxes.push({
      id: "title",
      x: 10,
      y: 30,
      w: 200,
      text: "My cover",
      fontSize: 24,
      color: "#ffffff",
    });
    const { view, history } = setup(doc);
    const snapshot = view.pluginPageAt("v", 1, 0)!;
    const before = JSON.stringify(doc);
    const picker = view.pluginCoverChoices("v", 1, snapshot.id);
    expect(picker.read().choices.every((choice) => choice.group)).toBe(true);
    expect(JSON.stringify(doc)).toBe(before);
    picker.change("cover-orb", "#abcdef");
    expect(page.backdrop).toEqual({ kind: "cover-orb", paperColor: "#abcdef" });
    expect(picker.read().selected).toBe("cover-orb");
    expect(picker.read().color).toBe("#abcdef");
    history.undo(doc);
    expect(JSON.stringify(doc)).toBe(before);
    history.redo(doc);
    expect(page.backdrop.kind).toBe("cover-orb");
  });

  it("does not insert an asynchronously read sticker into a replacement notebook", async () => {
    const { view } = setup(emptyDocument());
    let finish!: (bytes: ArrayBuffer) => void;
    const insert = vi.fn();
    Object.assign(view, {
      app: {
        vault: {
          getFileByPath: () => ({ path: "Stickers/test.svg", extension: "svg", basename: "test" }),
          readBinary: () =>
            new Promise<ArrayBuffer>((resolve) => {
              finish = resolve;
            }),
        },
      },
      insertImageBytes: insert,
    });
    const pending = view.insertPluginSticker({ kind: "file", path: "Stickers/test.svg" });
    Object.assign(view, { surface: {}, file: { path: "Other.notebook.md" } });
    finish(new ArrayBuffer(4));
    await pending;
    expect(insert).not.toHaveBeenCalled();
  });
});
