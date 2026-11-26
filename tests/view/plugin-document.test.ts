import { describe, expect, it, vi } from "vitest";
import type { Command } from "../../src/model/commands";
import { blankPage, type InkDocument, type Page } from "../../src/model/document";
import { DocumentEventRegistry } from "../../src/plugin-host/document";

const confirmation = vi.hoisted(() => ({ ask: vi.fn<() => Promise<boolean>>() }));
vi.mock("../../src/ui/confirm-modal", () => ({ ConfirmModal: { confirm: confirmation.ask } }));
vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");

function setup() {
  const first = blankPage("duplicate");
  const second = blankPage("duplicate");
  const doc = { pages: [first, second] } as InkDocument;
  const history: Command[] = [];
  const surface = {
    document: doc,
    currentPage: 1,
    editingText: false,
    goToPage: vi.fn(),
    applyCommand: (command: Command) => {
      command.apply(doc);
      history.push(command);
    },
  };
  const requestSave = vi.fn();
  const view = Object.assign(Object.create(InkView.prototype), {
    doc,
    surface,
    guard: { locked: false },
    pluginPageHandles: new WeakMap(),
    pluginPageCount: 0,
    pluginTextHandles: new WeakMap(),
    pluginTextCount: 0,
    pluginSectionHandles: new WeakMap(),
    pluginSectionCount: 0,
    requestSave,
  });
  return { view, doc, surface, first, second, history, requestSave };
}

describe("SDK page bookmark edits", () => {
  it("restores multi-page workflows when their plugins are disabled", async () => {
    const { view, doc, first, second, history } = setup();
    const transfer = vi.fn();
    Object.assign(view, {
      plugin: { pluginPageSelection: { run: () => false } },
      pluginView: "view-1",
      pluginDocumentEpoch: 1,
      pluginRevision: 0,
      isProtected: () => false,
      chooseNotebookFor: transfer,
    });
    view.movePages([1], 0);
    expect(doc.pages).toEqual([second, first]);
    history.pop()!.invert(doc);
    expect(doc.pages).toEqual([first, second]);
    view.selectionAction("bookmark", [0, 1]);
    expect([first.bookmarked, second.bookmarked]).toEqual([true, true]);
    history.pop()!.invert(doc);
    expect(first.bookmarked).toBeUndefined();
    expect(second.bookmarked).toBeUndefined();
    view.selectionAction("duplicate", [0]);
    expect(doc.pages).toHaveLength(3);
    history.pop()!.invert(doc);
    expect(doc.pages).toEqual([first, second]);
    view.selectionAction("move-to", [0]);
    expect(transfer).toHaveBeenCalledWith([0]);
    let answer!: (value: boolean) => void;
    confirmation.ask.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    view.selectionAction("delete", [1]);
    view.pluginRevision++;
    answer(true);
    await Promise.resolve();
    expect(doc.pages).toEqual([first, second]);
    confirmation.ask.mockResolvedValueOnce(true);
    view.selectionAction("delete", [1]);
    await Promise.resolve();
    expect(doc.pages).toEqual([first]);
    history.pop()!.invert(doc);
    expect(doc.pages).toEqual([first, second]);
  });

  it("edits selected pages as one undoable host command with stable ordering", () => {
    const { view, doc, history } = setup();
    const third = blankPage("third");
    doc.pages.push(third);
    Object.assign(view, { pluginView: "view-1", pluginDocumentEpoch: 1, pluginRevision: 0 });
    const firstId = view.pluginPageAt("view-1", 1, 0).id;
    const thirdId = view.pluginPageAt("view-1", 1, 2).id;
    const moved = view.editPluginPages("view-1", 1, {
      operation: "move-start",
      pages: [thirdId],
      expectedRevision: 0,
    });
    expect(moved).toMatchObject({ version: 1, changedPages: [thirdId] });
    expect(doc.pages[0]).toBe(third);
    expect(history).toHaveLength(1);
    history.pop()!.invert(doc);
    expect(doc.pages[2]).toBe(third);
    const duplicate = view.editPluginPages("view-1", 1, {
      operation: "duplicate",
      pages: [firstId],
      expectedRevision: 0,
    });
    expect(duplicate.changedPages).toHaveLength(2);
    expect(doc.pages).toHaveLength(4);
    history.pop()!.invert(doc);
    expect(doc.pages).toHaveLength(3);
    view.editPluginPages("view-1", 1, {
      operation: "bookmark",
      pages: [firstId, thirdId],
      expectedRevision: 0,
    });
    expect([doc.pages[0]!.bookmarked, doc.pages[2]!.bookmarked]).toEqual([true, true]);
    history.pop()!.invert(doc);
    expect("bookmarked" in doc.pages[0]!).toBe(false);
    expect("bookmarked" in doc.pages[2]!).toBe(false);
    view.editPluginPages("view-1", 1, {
      operation: "delete",
      pages: [thirdId],
      expectedRevision: 0,
    });
    expect(doc.pages).toHaveLength(2);
    history.pop()!.invert(doc);
    expect(doc.pages[2]).toBe(third);
  });

  it("rejects stale, protected and all-page selection edits without mutation", () => {
    const { view, doc, history } = setup();
    Object.assign(view, { pluginView: "view-1", pluginDocumentEpoch: 1, pluginRevision: 2 });
    const ids = [0, 1].map((index) => view.pluginPageAt("view-1", 1, index).id);
    const request = { operation: "delete", pages: ids, expectedRevision: 2 };
    expect(view.editPluginPages("view-1", 1, request)).toMatchObject({ code: "Unsupported" });
    expect(
      view.editPluginPages("view-1", 1, { ...request, pages: [ids[0]], expectedRevision: 1 }),
    ).toMatchObject({ code: "Conflict" });
    doc.readOnly = true;
    expect(view.editPluginPages("view-1", 1, { ...request, pages: [ids[0]] })).toMatchObject({
      code: "ReadOnly",
    });
    expect(history).toHaveLength(0);
    expect(doc.pages).toHaveLength(2);
  });

  it("inspects page geometry and content without lending mutable model objects", () => {
    const { view, second } = setup();
    Object.assign(view, { pluginView: "view-1", pluginDocumentEpoch: 1, pluginRevision: 0 });
    second.textBoxes.push({
      id: "t1",
      x: 2,
      y: 3,
      w: 40,
      text: "safe",
      color: "#123456",
      fontSize: 18,
    });
    second.sections = [{ id: "section", x: 1, y: 2, title: "Heading" }];
    const handle = view.pluginPageAt("view-1", 1, 1).id;
    const details = view.inspectPluginPage("view-1", 1, handle);
    expect(details).toMatchObject({
      version: 1,
      strokes: 0,
      images: 0,
      textBoxes: [{ text: "safe" }],
      sections: [{ title: "Heading" }],
    });
    details.geometry.width = 1;
    details.textBoxes[0].text = "changed";
    details.sections[0].title = "changed";
    expect(second.geometry.width).not.toBe(1);
    expect(second.textBoxes[0]!.text).toBe("safe");
    expect(second.sections[0]!.title).toBe("Heading");
    expect(view.inspectPluginPage("view-1", 2, handle)).toBeNull();
  });
  it("replaces text by generation-bound identity and undoes it exactly", () => {
    const { view, doc, surface, first, second, history } = setup();
    first.textBoxes.push({
      id: "t1",
      x: 1,
      y: 2,
      w: 50,
      text: "First",
      color: "#000000",
      fontSize: 20,
    });
    second.textBoxes.push({
      id: "t1",
      x: 3,
      y: 4,
      w: 60,
      text: "Second",
      color: "#000000",
      fontSize: 20,
    });
    Object.assign(view, { pluginView: "view-1", pluginDocumentEpoch: 1, pluginRevision: 0 });
    const firstPage = view.pluginPageAt("view-1", 1, 0).id;
    const secondPage = view.pluginPageAt("view-1", 1, 1).id;
    const firstBox = view.inspectPluginPage("view-1", 1, firstPage).textBoxes[0].id;
    const secondBox = view.inspectPluginPage("view-1", 1, secondPage).textBoxes[0].id;
    expect(firstBox).not.toBe(secondBox);
    const before = JSON.stringify(doc);
    const request = {
      label: "Replace text",
      expectedRevision: 0,
      intents: [{ kind: "set-text", page: secondPage, textBox: secondBox, text: "Changed" }],
    };
    expect(view.commitPluginDocument("view-1", 1, request)).toMatchObject({
      version: 1,
      changedPages: [secondPage],
    });
    expect(first.textBoxes[0]!.text).toBe("First");
    expect(second.textBoxes[0]!.text).toBe("Changed");
    const edit = history.pop()!;
    edit.invert(doc);
    expect(JSON.stringify(doc)).toBe(before);
    edit.apply(doc);
    expect(second.textBoxes[0]!.text).toBe("Changed");
    expect(
      view.commitPluginDocument("view-1", 1, {
        ...request,
        intents: [{ ...request.intents[0], page: firstPage }],
      }),
    ).toMatchObject({ code: "InvalidInput" });
    expect(
      view.commitPluginDocument("view-1", 1, {
        ...request,
        intents: [request.intents[0], request.intents[0]],
      }),
    ).toMatchObject({ code: "InvalidInput" });
    surface.editingText = true;
    expect(view.commitPluginDocument("view-1", 1, request)).toMatchObject({ code: "Unsupported" });
    surface.editingText = false;
    Object.assign(view, { pluginDocumentEpoch: 2 });
    expect(view.commitPluginDocument("view-1", 2, request)).toMatchObject({ code: "InvalidInput" });
  });

  it("commits validated page edits as one undo step with revision and detached snapshots", () => {
    const { view, doc, surface, first, second, history } = setup();
    const events = new DocumentEventRegistry();
    Object.assign(view, {
      pluginView: "view-1",
      pluginDocumentEpoch: 1,
      pluginRevision: 0,
      pluginKnownPages: [...doc.pages],
      plugin: { pluginDocumentEvents: events },
    });
    const page = view.pluginPageAt("view-1", 1, 1).id;
    const snapshot = view.pluginDocumentSnapshot("view-1", 1);
    snapshot.pages[1].title = "tampered";
    expect(second.title).toBeUndefined();
    surface.applyCommand = (command: Command) => {
      command.apply(doc);
      history.push(command);
      view.pluginDocumentChanged(undefined, "edit");
    };
    const request = {
      label: "Page details",
      expectedRevision: 0,
      intents: [
        { kind: "bookmark", page, bookmarked: true },
        { kind: "set-page-title", page, title: "Chapter" },
      ],
    };
    expect(view.commitPluginDocument("view-1", 1, request)).toEqual({
      version: 1,
      revision: 1,
      changedPages: [page],
    });
    expect(first.bookmarked).toBeUndefined();
    expect(second).toMatchObject({ bookmarked: true, title: "Chapter" });
    expect(history).toHaveLength(1);
    history[0]!.invert(doc);
    expect(second.bookmarked).toBeUndefined();
    expect(second.title).toBeUndefined();
    expect(view.commitPluginDocument("view-1", 1, request)).toMatchObject({ code: "Conflict" });
  });

  it("rejects a later invalid intent before any mutation and blocks protected edits", () => {
    const { view, doc, second, history } = setup();
    Object.assign(view, { pluginView: "view-1", pluginDocumentEpoch: 1, pluginRevision: 0 });
    const page = view.pluginPageAt("view-1", 1, 1).id;
    const intents = [
      { kind: "bookmark", page, bookmarked: true },
      { kind: "set-page-title", page, title: "  " },
    ];
    expect(
      view.commitPluginDocument("view-1", 1, { label: "Invalid", expectedRevision: 0, intents }),
    ).toMatchObject({ code: "InvalidInput" });
    expect(second.bookmarked).toBeUndefined();
    expect(history).toHaveLength(0);
    doc.readOnly = true;
    expect(
      view.commitPluginDocument("view-1", 1, {
        label: "Locked",
        expectedRevision: 0,
        intents: [intents[0]],
      }),
    ).toMatchObject({ code: "ReadOnly" });
    expect(view.pluginDocumentSnapshot("view-1", 2)).toBeNull();
    delete doc.readOnly;
    expect(
      view.commitPluginDocument("view-1", 1, {
        label: "Invalid placement",
        expectedRevision: 0,
        intents: [
          { kind: "bookmark", page, bookmarked: true },
          {
            kind: "add-text",
            page,
            text: "x",
            x: Number.NaN,
            y: 0,
            width: 100,
            fontSize: 18,
            color: "#112233",
          },
        ],
      }),
    ).toMatchObject({ code: "InvalidInput" });
    expect(second.bookmarked).toBeUndefined();
  });

  it("adds text to the intended duplicate-id page and inserts a page with exact undo", () => {
    const { view, doc, first, second, history } = setup();
    Object.assign(view, { pluginView: "view-1", pluginDocumentEpoch: 1, pluginRevision: 0 });
    const page = view.pluginPageAt("view-1", 1, 1).id;
    const text = (value: string) => ({
      kind: "add-text",
      page,
      text: value,
      x: 10,
      y: 20,
      width: 100,
      fontSize: 18,
      color: "#112233",
    });
    const receipt = view.commitPluginDocument("view-1", 1, {
      label: "Insert content",
      expectedRevision: 0,
      intents: [{ kind: "add-page", after: page }, text("first"), text("second")],
    });
    expect(receipt.changedPages).toHaveLength(2);
    expect(doc.pages).toHaveLength(3);
    expect(doc.pages[1]).toBe(second);
    expect(first.textBoxes).toHaveLength(0);
    expect(second.textBoxes.map((box: { text: string }) => box.text)).toEqual(["first", "second"]);
    expect(second.textBoxes[0]!.id).not.toBe(second.textBoxes[1]!.id);
    expect(history).toHaveLength(1);
    history[0]!.invert(doc);
    expect(doc.pages).toEqual([first, second]);
    expect(second.textBoxes).toHaveLength(0);
  });

  it("reports page lifecycle with host-minted identities after a change", () => {
    const { view, doc, second } = setup();
    const events = new DocumentEventRegistry();
    Object.assign(view, {
      pluginView: "view-1",
      pluginDocumentEpoch: 1,
      pluginRevision: 0,
      pluginKnownPages: [...doc.pages],
      plugin: { pluginDocumentEvents: events },
    });
    const firstId = view.pluginPageAt("view-1", 1, 0).id;
    const secondId = view.pluginPageAt("view-1", 1, 1).id;
    const seen: string[] = [];
    events.subscribe("view-1", 1, (event) =>
      seen.push(`${event.kind}:${"page" in event ? event.page : event.revision}`),
    );
    doc.pages = [second, blankPage("duplicate")];
    view.pluginDocumentChanged(undefined, "edit");
    expect(seen).toEqual([
      "document.changed:1",
      `page.removed:${firstId}`,
      `page.moved:${secondId}`,
      expect.stringMatching(/^page.added:view-1\/page-/),
    ]);
  });
  it("edits headings by object identity with undo and refuses stale or protected headings", () => {
    const { view, doc, first, second, history } = setup();
    const section = { id: "same", title: "Heading", x: 1, y: 2, custom: "preserved" };
    first.sections = [{ ...section }];
    second.sections = [section];
    const page = view.pluginPageAt("view-1", 1, 1);
    const heading = view.pluginSectionAt("view-1", 1, 1, section);
    expect(view.setPluginSectionTitle("view-1", 1, page.id, heading.id, "  ").code).toBe(
      "InvalidInput",
    );
    expect(second.sections?.[0]).toBe(section);
    expect(view.setPluginSectionTitle("view-1", 1, page.id, heading.id, "Changed")).toBeNull();
    expect(first.sections[0]!.title).toBe("Heading");
    expect(second.sections?.[0]?.title).toBe("Changed");
    expect(second.sections?.[0]).toMatchObject({ custom: "preserved" });
    expect(view.setPluginSectionTitle("view-1", 1, page.id, heading.id, null).code).toBe(
      "InvalidInput",
    );
    history[0]!.invert(doc);
    expect(second.sections?.[0]).toBe(section);
    doc.readOnly = true;
    expect(view.setPluginSectionTitle("view-1", 1, page.id, heading.id, null).code).toBe(
      "ReadOnly",
    );
    delete doc.readOnly;
    expect(view.setPluginSectionTitle("view-1", 1, page.id, heading.id, null)).toBeNull();
    expect(second.sections).toBeUndefined();
    history[1]!.invert(doc);
    expect(second.sections?.[0]).toBe(section);
  });

  it("uses page identity even when stored ids repeat and preserves undo", () => {
    const { view, doc, first, second, history, requestSave } = setup();
    expect(view.pluginPageAt("view-1", 1, 0).id).not.toBe(view.pluginPageAt("view-1", 1, 1).id);
    const page = view.currentPluginPage("view-1", 1);
    expect(view.setPluginPageBookmark("view-1", 1, page.id, true)).toBeNull();
    expect(first.bookmarked).toBeUndefined();
    expect(second.bookmarked).toBe(true);
    expect(requestSave).toHaveBeenCalledOnce();
    history[0]!.invert(doc);
    expect(second.bookmarked).toBeUndefined();
  });

  it("rejects removed and protected pages without changing the document", () => {
    const { view, doc, surface, second, history, requestSave } = setup();
    const page = view.currentPluginPage("view-1", 1);
    doc.readOnly = true;
    expect(view.setPluginPageBookmark("view-1", 1, page.id, true).code).toBe("ReadOnly");
    delete doc.readOnly;
    view.guard.locked = true;
    expect(view.setPluginPageBookmark("view-1", 1, page.id, true).code).toBe("ReadOnly");
    view.guard.locked = false;
    surface.document.pages = [doc.pages[0]!];
    expect(view.setPluginPageBookmark("view-1", 1, page.id, true).code).toBe("InvalidInput");
    expect(second.bookmarked).toBeUndefined();
    expect(history).toHaveLength(0);
    expect(requestSave).not.toHaveBeenCalled();
  });

  it("preserves bookmarking a practice page through its sidebar ribbon", () => {
    const { view, doc, second, history } = setup();
    doc.practice = {} as InkDocument["practice"];
    const page = view.pluginPageAt("view-1", 1, 1);
    expect(page.canBookmark).toBe(true);
    expect(view.setPluginPageBookmark("view-1", 1, page.id, true)).toBeNull();
    expect(second.bookmarked).toBe(true);
    history[0]!.invert(doc);
    expect(second.bookmarked).toBeUndefined();
  });

  it("does not accept a handle from another view or document generation", () => {
    const { view, history } = setup();
    const original = view.currentPluginPage("view-1", 1);
    expect(view.setPluginPageBookmark("view-2", 1, original.id, true).code).toBe("InvalidInput");
    expect(view.setPluginPageBookmark("view-1", 2, original.id, true).code).toBe("InvalidInput");
    const reloaded = view.currentPluginPage("view-1", 2);
    expect(reloaded.id).not.toBe(original.id);
    expect(view.setPluginPageBookmark("view-1", 2, original.id, true).code).toBe("InvalidInput");
    expect(history).toHaveLength(0);
  });

  it("links to the page's current position by identity, including in protected notebooks", () => {
    const { view, doc, first, second } = setup();
    const page = view.pluginPageAt("view-1", 1, 1);
    view.copyPageLink = vi.fn();
    doc.readOnly = true;
    doc.pages = [second, first];
    expect(view.copyPluginPageLink("view-1", 1, page.id)).toBeNull();
    expect(view.copyPageLink).toHaveBeenCalledWith(0);
    expect(view.copyPluginPageLink("view-1", 2, page.id).code).toBe("InvalidInput");
    expect(view.copyPageLink).toHaveBeenCalledOnce();
  });

  it("edits page tabs by identity with undo and respects read-only and single-page restrictions", () => {
    const { view, doc, first, second, history } = setup();
    const page = view.pluginPageAt("view-1", 1, 1);
    expect(view.setPluginPageTab("view-1", 1, page.id, true)).toBeNull();
    expect(first.tab).toBeUndefined();
    expect(second.tab).toBeTruthy();
    history[0]!.invert(doc);
    expect(second.tab).toBeUndefined();
    doc.readOnly = true;
    expect(view.setPluginPageTab("view-1", 1, page.id, true).code).toBe("ReadOnly");
    delete doc.readOnly;
    doc.single = true;
    expect(view.pluginPageAt("view-1", 1, 1).canTab).toBe(false);
    expect(view.setPluginPageTab("view-1", 1, page.id, true).code).toBe("Unsupported");
    delete doc.single;
    doc.practice = {} as InkDocument["practice"];
    expect(view.pluginPageAt("view-1", 1, 1).canTab).toBe(false);
    expect(view.setPluginPageTab("view-1", 1, page.id, true).code).toBe("Unsupported");
    expect(history).toHaveLength(1);
  });

  it("clears only the intended duplicate-id page and restores its strokes on undo", () => {
    const { view, doc, first, second, history } = setup();
    first.strokes = [{} as Page["strokes"][number]];
    second.strokes = [{} as Page["strokes"][number]];
    const original = second.strokes;
    const page = view.pluginPageAt("view-1", 1, 1);
    expect(view.clearPluginPage("view-1", 1, page.id)).toBeNull();
    expect(first.strokes).toHaveLength(1);
    expect(second.strokes).toHaveLength(0);
    history[0]!.invert(doc);
    expect(second.strokes).toBe(original);
    doc.readOnly = true;
    expect(view.clearPluginPage("view-1", 1, page.id).code).toBe("ReadOnly");
    expect(history).toHaveLength(1);
  });

  it("moves the chosen duplicate-id page and preserves undo and edit restrictions", () => {
    const { view, doc, surface, first, second, history, requestSave } = setup();
    const page = view.pluginPageAt("view-1", 1, 1);
    expect(view.movePluginPage("view-1", 1, page.id, "up")).toBeNull();
    expect(doc.pages[0]).toBe(second);
    expect(doc.pages[1]).toBe(first);
    expect(surface.goToPage).toHaveBeenCalledWith(0, true);
    expect(requestSave).toHaveBeenCalledOnce();
    history[0]!.invert(doc);
    expect(doc.pages[0]).toBe(first);
    expect(doc.pages[1]).toBe(second);
    expect(view.movePluginPage("view-1", 1, page.id, "down").code).toBe("Unsupported");
    doc.readOnly = true;
    expect(view.movePluginPage("view-1", 1, page.id, "up").code).toBe("ReadOnly");
    delete doc.readOnly;
    doc.single = true;
    expect(view.pluginPageAt("view-1", 1, 1).canReorder).toBe(false);
    expect(view.movePluginPage("view-1", 1, page.id, "up").code).toBe("Unsupported");
    expect(history).toHaveLength(1);
  });

  it("duplicates and deletes the intended page and restores the original on undo", () => {
    const { view, doc, surface, first, second, history } = setup();
    const page = view.pluginPageAt("view-1", 1, 1);
    expect(view.duplicatePluginPage("view-1", 1, page.id)).toBeNull();
    expect(doc.pages).toHaveLength(3);
    expect(doc.pages[1]).toBe(second);
    expect(doc.pages[2]).not.toBe(second);
    expect(surface.goToPage).toHaveBeenCalledWith(2, true);
    history[0]!.invert(doc);
    expect(doc.pages).toHaveLength(2);
    expect(view.deletePluginPage("view-1", 1, page.id)).toBeNull();
    expect(doc.pages).toHaveLength(1);
    expect(doc.pages[0]).toBe(first);
    history[1]!.invert(doc);
    expect(doc.pages[1]).toBe(second);
    doc.pages = [second];
    expect(view.deletePluginPage("view-1", 1, page.id).code).toBe("Unsupported");
    doc.readOnly = true;
    expect(view.duplicatePluginPage("view-1", 1, page.id).code).toBe("ReadOnly");
    delete doc.readOnly;
    doc.single = true;
    expect(view.duplicatePluginPage("view-1", 1, page.id).code).toBe("Unsupported");
  });

  it("changes a page title by identity and preserves undo and read-only safety", () => {
    const { view, doc, first, second, history } = setup();
    const page = view.pluginPageAt("view-1", 1, 1);
    expect(view.assertPluginPageEditable("view-1", 1, page.id)).toBeNull();
    expect(view.setPluginPageTitle("view-1", 1, page.id, " Chapter ")).toBeNull();
    expect(first.title).toBeUndefined();
    expect(second.title).toBe("Chapter");
    history[0]!.invert(doc);
    expect(second.title).toBeUndefined();
    doc.readOnly = true;
    expect(view.assertPluginPageEditable("view-1", 1, page.id).code).toBe("ReadOnly");
    expect(view.setPluginPageTitle("view-1", 1, page.id, "New").code).toBe("ReadOnly");
    expect(history).toHaveLength(1);
  });
});
