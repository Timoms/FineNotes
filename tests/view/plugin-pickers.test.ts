import { describe, expect, it, vi } from "vitest";
import { blankPage, emptyDocument, type InkDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import type { Command } from "../../src/model/commands";
import { SelectionSaveRegistry } from "../../src/plugin-host/content";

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
  it("binds a sticker destination to the selection, document and original contribution", () => {
    const doc = emptyDocument();
    const { view, surface } = setup(doc);
    const offers = new SelectionSaveRegistry();
    const offer = { pluginId: "stickers", library: "stickers", collection: "Mine" } as const;
    const remove = offers.add(offer);
    Object.assign((view as unknown as { plugin: object }).plugin, { pluginSelectionSaves: offers });
    const prepare = (selected: () => boolean) => view["prepareStickerSave"](selected);
    let selected = true;
    const target = prepare(() => selected)!;
    expect(target.current()).toBe(true);
    selected = false;
    expect(target.current()).toBe(false);
    selected = true;
    surface.document = emptyDocument();
    expect(target.current()).toBe(false);
    surface.document = doc;
    remove();
    expect(prepare(() => true)).toBeNull();
    offers.add({ ...offer });
    expect(target.current()).toBe(false);
    expect(prepare(() => true)?.current()).toBe(true);
  });

  it("preserves complete recent templates, the target page identity and exact undo/redo after reordering", () => {
    const doc = emptyDocument();
    doc.pages.push(blankPage(doc.pages[0]!.id, { width: 900, height: 1100 }));
    const { view, history, surface } = setup(doc);
    const snapshot = view.pluginPageAt("v", 1, 1)!;
    const beforeRead = JSON.stringify(doc);
    const picker = view.pluginRecentTemplates("v", 1, snapshot.id);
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
    const placement = { at: null, sticky: null };
    const pending = view.insertPluginLibraryImage("Stickers/test.svg", placement, () => true);
    Object.assign(view, { surface: {}, file: { path: "Other.notebook.md" } });
    finish(new ArrayBuffer(4));
    await expect(pending).resolves.toBe(false);
    expect(insert).not.toHaveBeenCalled();
  });

  it("does not insert a library picture once the plugin's view has moved on", async () => {
    const { view } = setup(emptyDocument());
    let current = true;
    let moveOnWhileReading = true;
    const insert = vi.fn(async () => ({}));
    Object.assign(view, {
      app: {
        vault: {
          getFileByPath: () => ({ path: "Stickers/test.svg", extension: "svg", basename: "test" }),
          readBinary: async () => {
            if (moveOnWhileReading) current = false;
            return new ArrayBuffer(4);
          },
        },
      },
      insertImageBytes: insert,
    });
    const placement = { at: null, sticky: null };
    await expect(
      view.insertPluginLibraryImage("Stickers/test.svg", placement, () => current),
    ).resolves.toBe(false);
    expect(insert).not.toHaveBeenCalled();
    current = true;
    moveOnWhileReading = false;
    await expect(
      view.insertPluginLibraryImage("Stickers/test.svg", placement, () => current),
    ).resolves.toBe(true);
    expect(insert).toHaveBeenCalledWith(expect.any(ArrayBuffer), "image/svg+xml", "test", {});
  });

  it("places a plugin's sticky note where it was dropped, keeping the notebook format", async () => {
    const { view } = setup(emptyDocument());
    const insert = vi.fn(
      async (_bytes: ArrayBuffer, _mime: string, _name: string, _options: unknown) => ({}),
    );
    Object.assign(view, {
      insertImageBytes: insert,
      surface: { pagePointAtClient: () => ({ pageIndex: 1, x: 30, y: 40 }) },
    });
    const placement = {
      at: { x: 300, y: 400 },
      sticky: { color: "#ffd95a", type: "note" as const },
    };
    await view.insertPluginSvg("<svg></svg>", "Sticky note ffd95a", placement);
    const options = insert.mock.calls[0]![3] as {
      pageIndex: number;
      center: { x: number; y: number };
      configure: (image: Record<string, unknown>) => void;
    };
    expect(options.pageIndex).toBe(1);
    expect(options.center).toEqual({ x: 30, y: 40 });
    const note: Record<string, unknown> = {};
    options.configure(note);
    expect(note.sticky).toEqual({ color: "#ffd95a", strokes: [] });
    const tab: Record<string, unknown> = {};
    await view.insertPluginSvg("<svg></svg>", "Index tab", {
      at: null,
      sticky: { color: "#ffd95a", type: "index-tab" },
    });
    (insert.mock.calls[1]![3] as typeof options).configure(tab);
    expect(tab.sticky).toEqual({ color: "#ffd95a", type: "index-tab", strokes: [] });
  });
});
