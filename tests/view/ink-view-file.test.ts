/**
 * The notebook view's file handling, without its DOM: what it saves after a
 * load, and the protection that stops a bad read from being saved over a
 * good file. A note read back empty while its file is not (an iCloud
 * placeholder, a sync caught half-way), or whose ink block will not decode,
 * must be written back byte for byte, and the note must refuse edits until
 * a clean load. This only happens for real on the iPad, so it is pinned here.
 *
 * Also: "Clear page" dropping only
 * that page's transcription. Written against the view as it stood at 0.9.0,
 * before it was rewritten.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrokeBuilder } from "../../src/ink/stroke-builder";
import type { InkDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import { AddStrokeToPage } from "../../src/model/page-commands";
import { InkSurface } from "../../src/view/ink-surface";
import { hasNotebookRecoveries, saveNotebookRecoveries } from "../../src/view/notebook-recovery";
import type { LlmVendor } from "../../src/recognition/llm-request";
import type { AskConversation, AskSessionPorts } from "../../src/sdk";
import { TFile, WorkspaceLeaf, notices, resetFakes } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { InkView } = await import("../../src/view/ink-view");
const { DEFAULT_SETTINGS } = await import("../../src/settings");
const { buildInkFile, parseInkFile } = await import("../../src/model/serialize");
const { blankPage, emptyDocument } = await import("../../src/model/document");
const { readTextSection, writeTextSection } = await import("../../src/recognition/text-layer");
const { pageKeys, updatePageTranscripts } = await import("../../src/recognition/page-transcripts");
const { encodeDocument } = await import("../../src/model/serialize");
const { VENDORS } = await import("../../src/recognition/llm-request");
const { StartupLog } = await import("../../src/view/startup-log");

type View = InstanceType<typeof InkView>;

/** The members a test reaches that TypeScript keeps private. */
interface Inside {
  saveRequests: number;
  doc: { recognizedHash?: string; pages: { id: string }[] };
  surface: unknown;
  clearPage(): void;
  isProtected(): boolean;
  requestBodySave(): void;
  requestSaveOf(pages: readonly string[]): void;
}

function fakePlugin(settings: Record<string, unknown> = {}) {
  const merged = { ...DEFAULT_SETTINGS, ...settings };
  return {
    settings: merged,
    manifest: { id: "goodobsidian", name: "GoodObsidian", version: "0.9.0" },
    // The real rule, from GoodObsidianPlugin.consentedTo.
    consentedTo: (vendor: LlmVendor) =>
      VENDORS[vendor].userEndpoint ? merged.customConsentGiven : merged.cloudConsentGiven,
    runRecognition: vi.fn(() => Promise.resolve()),
    activeProvider: () => ({ id: "llm-byok", requiresNetwork: true }),
    maybeShowScribbleNotice: () => Promise.resolve(),
    // Files moved while the note was closed (#14): `moves` is what the log knows.
    moves: {} as Record<string, string>,
    fileMoves: {
      log: () => Object.entries(plugin.moves).map(([from, to]) => ({ from, to })),
      relink: (path: string) => plugin.moves[path],
    },
    startup: new StartupLog(() => 0),
  };
}

let plugin: ReturnType<typeof fakePlugin>;

function openView(
  bytesOnDisk: number | null = 100,
  settings: Record<string, unknown> = {},
  app: object = {},
): View {
  plugin = fakePlugin(settings);
  const view = new InkView(new WorkspaceLeaf(app) as never, plugin as never);
  if (bytesOnDisk !== null) {
    (view as unknown as { file: TFile }).file = new TFile("Physics.notebook.md", bytesOnDisk);
  }
  return view;
}

/**
 * Two notes that read back the same: the same body and notebook. A view
 * compresses a fresh notebook at its quicker save level, so only what it
 * decodes to is pinned; a note saved unchanged is pinned byte for byte by
 * "saves the note rebuilt from what it read".
 */
function expectSameNote(actual: string, expected: string): void {
  const a = parseInkFile(actual, 1024);
  const b = parseInkFile(expected, 1024);
  expect(a.body).toBe(b.body);
  expect(a.doc).toEqual(b.doc);
}

function inside(view: View): Inside {
  return view as unknown as Inside;
}

function notebookFile(body = "# Physics\n\nMy prose.\n"): string {
  const doc = emptyDocument(1024);
  doc.pages[0].strokes.push({
    id: "s1",
    tool: "pen",
    color: "#1a1a1a",
    size: 3,
    pts: [10, 20, 0.5, 30, 40, 0.5],
  } as never);
  return buildInkFile(body, doc);
}

beforeEach(() => {
  resetFakes();
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a clean load", () => {
  it("disposes the old Ask conversation before replacing the notebook", () => {
    const view = openView();
    view.setViewData(notebookFile(), true);
    const dispose = vi.fn();
    const close = vi.fn();
    Object.assign(view, { askSession: { dispose }, chatPanel: { close } });
    view.setViewData(notebookFile(), true);
    expect(dispose).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect((view as unknown as { askSession: unknown }).askSession).toBeNull();
  });
  it("saves the note rebuilt from what it read", () => {
    const view = openView();
    const text = notebookFile();
    view.setViewData(text, true);
    const parsed = parseInkFile(text, 1024);
    expect(view.getViewData()).toBe(buildInkFile(parsed.body, parsed.doc!));
    expect(notices).toEqual([]);
    expect(inside(view).isProtected()).toBe(false);
  });

  it("gives a note without an ink block a fresh notebook", () => {
    const view = openView();
    view.setViewData("---\ngoodobsidian: true\n---\nJust prose.\n", true);
    expectSameNote(
      view.getViewData(),
      buildInkFile("---\ngoodobsidian: true\n---\nJust prose.\n", emptyDocument(1024)),
    );
    expect(notices).toEqual([]);
  });

  it("uses the paper width setting for that fresh notebook", () => {
    const view = openView(100, { paperWidth: 800 });
    view.setViewData("Just prose.\n", true);
    expectSameNote(view.getViewData(), buildInkFile("Just prose.\n", emptyDocument(800)));
  });

  it("treats an empty read of an empty file as an empty note", () => {
    const view = openView(0);
    view.setViewData("", true);
    expectSameNote(view.getViewData(), buildInkFile("", emptyDocument(1024)));
    expect(notices).toEqual([]);
  });

  it("treats an empty read as empty when there is no file to compare", () => {
    const view = openView(null);
    view.setViewData("", true);
    expectSameNote(view.getViewData(), buildInkFile("", emptyDocument(1024)));
  });
});

it("scopes Ask storage and revokes its conversation on plugin shutdown", async () => {
  const view = openView();
  view.setViewData(notebookFile(), true);
  let deps!: AskSessionPorts;
  const dispose = vi.fn();
  const session = { dispose } as unknown as AskConversation;
  const binding = view.registerAskConversation(
    () => true,
    (provided) => {
      deps = provided;
      return session;
    },
  );
  const open = view as unknown as { askConversation(): AskConversation };
  expect(open.askConversation()).toBe(session);
  expect(() => deps.startAsk([], () => {})).toThrow("not authorized");
  expect(await deps.readFile("private.md")).toBeNull();
  await expect(deps.unsave("private.md")).rejects.toThrow("unavailable");
  await expect(deps.preparePages(Array(11).fill(1))).rejects.toThrow("Invalid Ask page selection");
  binding.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  await expect(deps.preparePages([1])).rejects.toThrow("changed");
  expect(() => deps.startAsk([], () => {})).toThrow("not authorized");
});

describe("files that moved while the note was closed (#14)", () => {
  function noteWithPdf(path: string): string {
    const doc = emptyDocument(1024);
    const page = blankPage("p2");
    page.backdrop = { kind: "pdf", path, page: 0 };
    doc.pages.push(page);
    return buildInkFile("# Physics", doc);
  }
  const pdfOf = (text: string) => parseInkFile(text, 1024).doc?.pages[1].backdrop;

  it("are relinked on load, and the note is saved", () => {
    const view = openView();
    plugin.moves["Lecture.pdf"] = "Courses/Lecture.pdf";
    const saves = inside(view).saveRequests;
    view.setViewData(noteWithPdf("Lecture.pdf"), true);
    expect(pdfOf(view.getViewData())).toEqual({
      kind: "pdf",
      path: "Courses/Lecture.pdf",
      page: 0,
    });
    expect(inside(view).saveRequests).toBeGreaterThan(saves);
  });

  it("leave a note alone when nothing it points at moved", () => {
    const view = openView();
    plugin.moves["Other.pdf"] = "Courses/Other.pdf";
    const saves = inside(view).saveRequests;
    const text = noteWithPdf("Lecture.pdf");
    view.setViewData(text, true);
    expect(view.getViewData()).toBe(text);
    expect(inside(view).saveRequests).toBe(saves);
  });
});

describe("a load that cannot be trusted", () => {
  const good = notebookFile();
  const block = good.slice(good.indexOf("%%goodobsidian"));
  const suspect: [string, string, number][] = [
    ["an empty read of a file with bytes on disk", "", 100],
    ["a whitespace-only read of a file with bytes on disk", " \n\t\n", 100],
    ["a byte-order mark alone", "﻿", 100],
    ["an ink block that does not decode", "Prose.\n\n%%goodobsidian\nv2:@@@@\n%%\n", 100],
    ["a legacy ink block that does not decode", "Prose.\n\n%%inkedmark\nv2:@@@@\n%%\n", 100],
    ["an ink block cut off by a partial sync", good.slice(0, good.length - 12), 100],
    ["a block from a newer format", "%%goodobsidian\nv9:AAAA\n%%\n", 100],
    [
      "an unreadable block even when the file size is unknown",
      `${block}x`.replace("v2:", "v2:!"),
      0,
    ],
  ];

  it.each(suspect)("%s is saved back exactly as read", (_what, text, size) => {
    const view = openView(size);
    view.setViewData(text, true);
    expect(view.getViewData()).toBe(text);
    expect(inside(view).isProtected()).toBe(true);
    expect(notices.length).toBeGreaterThanOrEqual(1);
  });

  it("never writes a held load, including on close", async () => {
    const process = vi.fn();
    const view = openView(100, {}, { vault: { process } });
    view.setViewData("Prose.\n\n%%goodobsidian\nv2:@@@@\n%%\n", true);
    await view.save();
    await view.save(true);
    expect(process).not.toHaveBeenCalled();
  });

  it("keeps a synced notebook out of Obsidian's plain-text merge", () => {
    expect(openView().isPlaintext).toBe(false);
  });

  it("says so once on load", () => {
    const view = openView();
    view.setViewData("", true);
    expect(notices).toHaveLength(1);
    expect(notices[0].timeout).toBe(10000);
  });

  it("refuses to transcribe, quietly when in the background", async () => {
    const view = openView();
    view.setViewData("", true);
    const provider = { id: "llm-byok", requiresNetwork: true, recognize: vi.fn() };
    const before = notices.length;
    view.prepareTranscription(provider as never, true);
    expect(notices).toHaveLength(before);
    view.prepareTranscription(provider as never);
    expect(notices).toHaveLength(before + 1);
    expect(provider.recognize).not.toHaveBeenCalled();
  });

  it("refuses pictures", async () => {
    const view = openView();
    view.setViewData("", true);
    expect(await view.insertImageBytes(new ArrayBuffer(4), "image/png", "x.png")).toBeNull();
  });

  it("lifts once the file loads cleanly", () => {
    const view = openView();
    view.setViewData("", true);
    const text = notebookFile();
    view.setViewData(text, true);
    const parsed = parseInkFile(text, 1024);
    expect(view.getViewData()).toBe(buildInkFile(parsed.body, parsed.doc!));
    expect(inside(view).isProtected()).toBe(false);
  });

  it("holds through clear(), until the next load", () => {
    const view = openView();
    view.setViewData("", true);
    view.clear();
    expect(view.getViewData()).toBe("");
    view.setViewData("Prose.\n", true);
    expectSameNote(view.getViewData(), buildInkFile("Prose.\n", emptyDocument(1024)));
  });

  it("does not mistake a marker-free note for a broken one", () => {
    const view = openView();
    view.setViewData("I wrote %%GoodObsidian%% in my prose.\n", true);
    expect(inside(view).isProtected()).toBe(false);
    expect(notices).toEqual([]);
  });

  it("reads a good block even with the marker named again in the prose", () => {
    const view = openView();
    const text = notebookFile("About the %%goodobsidian block.\n");
    view.setViewData(text, true);
    expect(inside(view).isProtected()).toBe(false);
  });
});

describe("clear()", () => {
  it("forgets the note, so an unloaded view saves an empty notebook", () => {
    const view = openView();
    view.setViewData(notebookFile(), true);
    view.clear();
    expectSameNote(view.getViewData(), buildInkFile("", emptyDocument(1024)));
  });
});

describe("transcription lifetime", () => {
  it("does not send or save a result after its view becomes stale", async () => {
    const view = openView();
    view.setViewData(notebookFile(), true);
    let live = true;
    let finish!: (value: null) => void;
    const render = new Promise<null>((resolve) => {
      finish = resolve;
    });
    const save = vi.fn();
    Object.assign(view, { mounted: true, renderForAi: () => render, writeTranscripts: save });
    const provider = { id: "llm-byok", requiresNetwork: true, recognize: vi.fn() };
    const job = view.prepareTranscription(provider as never, true, () => live)!;
    job.begin();
    const pending = job.read(0);
    live = false;
    finish(null);
    await pending;
    job.finish();
    expect(provider.recognize).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();

    live = true;
    let reply!: (result: { text: string }) => void;
    const response = new Promise<{ text: string }>((resolve) => {
      reply = resolve;
    });
    Object.assign(view, { renderForAi: async () => null });
    provider.recognize.mockReturnValue(response);
    const second = view.prepareTranscription(provider as never, true, () => live)!;
    second.begin();
    const reading = second.read(0);
    await Promise.resolve();
    expect(provider.recognize).toHaveBeenCalledOnce();
    live = false;
    reply({ text: "late" });
    await reading;
    second.finish();
    expect(save).not.toHaveBeenCalled();
  });
});

it("does not allow an image job to send without consent or after its view expires", async () => {
  const view = openView();
  view.setViewData(notebookFile(), true);
  const confirmAiSend = vi.fn(async () => true);
  Object.assign(plugin, {
    imageAiConfig: () => ({ vendor: "openai", model: "test", apiKey: "unused" }),
    confirmAiSend,
  });
  let live = true;
  const job = view.prepareImageGeneration(() => live, {} as never);
  expect(job).not.toBeNull();
  expect(() => job!.generate("test", "square")).toThrow("not authorized");
  expect(await job!.confirm()).toBe(true);
  live = false;
  expect(() => job!.generate("test", "square")).toThrow("not authorized");
  expect(await job!.confirm()).toBe(false);
  expect(confirmAiSend).toHaveBeenCalledOnce();
});

describe("clearing a page", () => {
  function twoPageNote(): string {
    const doc = emptyDocument(1024);
    doc.pages.push(blankPage("p2"));
    doc.recognizedHash = "old";
    const keys = pageKeys(doc.pages);
    const section = updatePageTranscripts(null, keys, [
      { key: keys[0], text: "first page words", hash: "h1" },
      { key: keys[1], text: "second page words", hash: "h2" },
    ]);
    const body = writeTextSection("# Title\n\nMy own prose.\n", section);
    return `${body}\n\n%%goodobsidian\n${encodeDocument(doc)}\n%%\n`;
  }

  it("drops only that page's transcription, and the old whole-note hash", () => {
    const view = openView();
    view.setViewData(twoPageNote(), true);
    const surfaceClear = vi.fn(() => true);
    inside(view).surface = { clearStrokes: surfaceClear, currentPage: 0 };
    const saves = inside(view).saveRequests;
    inside(view).clearPage();
    expect(surfaceClear).toHaveBeenCalledTimes(1);
    const saved = parseInkFile(view.getViewData(), 1024);
    const section = readTextSection(saved.body) ?? "";
    expect(section).not.toContain("first page words");
    expect(section).toContain("second page words");
    expect(saved.body).toContain("My own prose.");
    expect(saved.doc?.recognizedHash).toBeUndefined();
    expect(inside(view).saveRequests).toBeGreaterThan(saves);
  });

  it("does nothing when the page had nothing to clear", () => {
    const view = openView();
    const text = twoPageNote();
    view.setViewData(text, true);
    inside(view).surface = { clearStrokes: () => false, currentPage: 0 };
    const saves = inside(view).saveRequests;
    inside(view).clearPage();
    expect(inside(view).saveRequests).toBe(saves);
    expect(parseInkFile(view.getViewData(), 1024).doc?.recognizedHash).toBe("old");
  });

  it("leaves a note without a transcription section without one", () => {
    const view = openView();
    view.setViewData(notebookFile("Prose only.\n"), true);
    inside(view).surface = { clearStrokes: () => true, currentPage: 0 };
    inside(view).clearPage();
    const saved = parseInkFile(view.getViewData(), 1024);
    expect(readTextSection(saved.body)).toBeNull();
    expect(saved.body.trim()).toBe("Prose only.");
  });
});

describe("revision-checked notebook writes", () => {
  function fixture() {
    let disk = notebookFile();
    let beforeCompare = async () => {};
    let afterCompare = async () => {};
    let failWrite = false;
    let failRecovery = false;
    const copies = new Map<string, string>();
    let vaultWrites: Promise<unknown> = Promise.resolve();
    const process = vi.fn((_file: TFile, compare: (text: string) => string) => {
      const transaction = async () => {
        await beforeCompare();
        const next = compare(disk);
        await afterCompare();
        if (failWrite) throw new Error("disk full");
        disk = next;
        return disk;
      };
      const result = vaultWrites.then(transaction, transaction);
      vaultWrites = result;
      return result;
    });
    const create = vi.fn(async (path: string, text: string) => {
      if (failRecovery || copies.has(path)) throw new Error("cannot create");
      copies.set(path, text);
      return new TFile(path, text.length);
    });
    const app = {
      vault: { process, create, getAbstractFileByPath: (path: string) => copies.get(path) ?? null },
    };
    const view = openView(disk.length, {}, app);
    view.setViewData(disk, true);
    Object.assign(view.contentEl, { empty: vi.fn() });
    return {
      view,
      process,
      copies,
      create,
      contents: () => disk,
      externalEdit: (text: string) => {
        disk = text;
      },
      delay: (before: () => Promise<void>) => {
        beforeCompare = before;
      },
      afterCompare: (after: () => Promise<void>) => {
        afterCompare = after;
      },
      fail: (fail: boolean) => {
        failWrite = fail;
      },
      failRecovery: (fail: boolean) => {
        failRecovery = fail;
      },
      edit: (noteBody: string) => {
        Object.assign(view, { noteBody });
        inside(view).requestBodySave();
      },
    };
  }

  it("rejects an external edit arriving inside a save during stroke rejoining", async () => {
    const f = fixture();
    const external = notebookFile("External text edit.\n");
    const doc = inside(f.view).doc as InkDocument;
    const page = doc.pages[0];
    const stroke = page.strokes.pop()!;
    const command = new AddStrokeToPage(page.id, stroke);
    const history = new History();
    history.push(doc, command);
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: true });
    builder.add({ x: 10, y: 20, pressure: 0.5 });
    builder.addFinal({ x: 30, y: 40, pressure: 0.5 });
    const box = { index: 0 };
    const surface = Object.assign(
      Object.create(InkSurface.prototype) as {
        resumeLifted(box: unknown, point: { x: number; y: number }): StrokeBuilder | null;
        builder: StrokeBuilder | null;
      },
      {
        doc,
        history,
        builder,
        activePage: box,
        rejoinHidden: new Set<string>(),
        inkDraft: { document: doc, page, revision: 0 },
        lastLift: {
          t: performance.now(),
          boxIndex: 0,
          pageId: page.id,
          x: 30,
          y: 40,
          builder,
          stroke,
          command,
        },
        currentStyle: () => ({ color: stroke.color, size: stroke.size, tool: stroke.tool }),
        atFitZoom: (value: number) => value,
        renderDry: vi.fn(),
        callbacks: {},
        wetFrame: 0,
        diagSums: { rejoins: 0 },
      },
    );
    expect(surface.resumeLifted(box, { x: 31, y: 41 })).toBe(builder);
    Object.assign(f.view, { surface });
    f.edit("Local text edit.\n");
    f.delay(async () => f.externalEdit(external));
    await f.view.save();
    await f.view.save(true);
    expect(f.contents()).toBe(external);
    expect(surface.builder).toBeNull();
    expect(page.strokes).toEqual([stroke]);
    expect(history.undo(doc)).toBe(command);
    expect(history.redo(doc)).toBe(command);
    expect(f.process).toHaveBeenCalledOnce();
    expect(notices).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("changed on disk") }),
    );
  });

  it("rejects a second view's conflicting write against the same revision", async () => {
    const f = fixture();
    const other = openView(100, {}, { vault: { process: f.process } });
    other.setViewData(f.contents(), true);
    f.edit("First view.\n");
    Object.assign(other, { noteBody: "Second view.\n" });
    inside(other).requestBodySave();
    await Promise.all([f.view.save(), other.save()]);
    expect(parseInkFile(f.contents(), 1024).body).toContain("First view");
    expect(inside(other).isProtected()).toBe(true);
  });

  it("rejects a delayed write after the document has reloaded", async () => {
    const f = fixture();
    const external = notebookFile("Replacement text.\n");
    f.edit("Local text edit.\n");
    f.delay(async () => {
      f.externalEdit(external);
      f.view.setViewData(external, true);
    });
    await f.view.save();
    expect(f.contents()).toBe(external);
    expect(parseInkFile(f.view.getViewData(), 1024).body).toContain("Replacement text");
    expect(parseInkFile([...f.copies.values()][0], 1024).body).toContain("Local text edit");
  });

  it("keeps dirty text on a same-file external reload and can save after the conflict resolves", async () => {
    const f = fixture();
    const baseline = f.contents();
    const external = notebookFile("External text.\n");
    f.edit("Local text.\n");
    f.externalEdit(external);
    f.view.setViewData(external, false);
    expect(inside(f.view).isProtected()).toBe(true);
    await f.view.save(true);
    expect(f.contents()).toBe(external);
    expect(parseInkFile(f.view.getViewData(), 1024).body).toContain("Local text");
    f.externalEdit(baseline);
    f.view.setViewData(baseline, false);
    expect(inside(f.view).isProtected()).toBe(false);
    await f.view.save();
    expect(parseInkFile(f.contents(), 1024).body).toContain("Local text");
  });

  it("serializes competing saves and advances the baseline only after success", async () => {
    const f = fixture();
    const original = f.contents();
    f.edit("First change.\n");
    f.fail(true);
    await f.view.save();
    expect(f.contents()).toBe(original);
    expect(notices).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("disk full") }),
    );
    f.fail(false);
    let resume!: () => void;
    f.delay(
      () =>
        new Promise((resolve) => {
          resume = resolve;
        }),
    );
    const first = f.view.save();
    await vi.waitFor(() => expect(resume).toBeTypeOf("function"));
    f.edit("Second change.\n");
    const second = f.view.save();
    f.delay(async () => {});
    resume();
    await Promise.all([first, second]);
    expect(f.process).toHaveBeenCalledTimes(3);
    expect(parseInkFile(f.contents(), 1024).body).toContain("Second change");
    expectSameNote(f.contents(), f.view.getViewData());
  });

  it("keeps the active document when Obsidian echoes this view's own write", async () => {
    const f = fixture();
    const document = inside(f.view).doc;
    f.edit("Local edit.\n");
    const process = f.process.getMockImplementation()!;
    f.process.mockImplementation(async (file, compare) => {
      const text = await process(file, compare);
      f.view.setViewData(text, false);
      return text;
    });
    await f.view.save();
    expect(inside(f.view).doc).toBe(document);
  });

  it("saves the loaded revision before closing the view", async () => {
    const f = fixture();
    Object.assign(f.view.contentEl, { empty: vi.fn() });
    f.edit("Last edit before closing.\n");
    await f.view.onClose();
    expect(f.process).toHaveBeenCalledOnce();
    expect(parseInkFile(f.contents(), 1024).body).toContain("Last edit before closing");
    await f.view.save();
    expect(f.process).toHaveBeenCalledOnce();
  });

  it("keeps prose entered while the final save is in flight", async () => {
    const f = fixture();
    f.edit("First edit before closing.\n");
    f.delay(async () => {
      f.delay(async () => {});
      f.edit("Last edit during closing save.\n");
    });
    await f.view.onClose();
    expect(f.process).toHaveBeenCalledTimes(2);
    expect(f.copies.size).toBe(0);
    expect(notices).toEqual([]);
    expect(parseInkFile(f.contents(), 1024).body).toContain("Last edit during closing save");
  });

  it("flushes mixed prose, ink and undo/redo revisions after older writes complete", async () => {
    const f = fixture();
    const doc = inside(f.view).doc as InkDocument;
    const history = new History();
    const page = doc.pages[0];
    const stroke = { ...page.strokes[0], id: "s2" };
    history.push(doc, new AddStrokeToPage(page.id, stroke));
    inside(f.view).requestSaveOf([page.id]);
    f.edit("First edit.\n");

    let finishFirst!: () => void;
    f.afterCompare(
      () =>
        new Promise((resolve) => {
          finishFirst = resolve;
        }),
    );
    const saving = f.view.save();
    await vi.waitFor(() => expect(finishFirst).toBeTypeOf("function"));
    history.undo(doc);
    inside(f.view).requestSaveOf([page.id]);
    f.edit("Second edit.\n");
    f.afterCompare(async () => {
      f.afterCompare(async () => {});
      history.redo(doc);
      inside(f.view).requestSaveOf([page.id]);
      f.edit("Third edit.\n");
    });
    const unloading = f.view.onUnloadFile(f.view.file!);
    finishFirst();
    await Promise.all([saving, unloading]);
    expect(f.process).toHaveBeenCalledTimes(3);
    const saved = parseInkFile(f.contents(), 1024);
    expect(saved.body).toContain("Third edit");
    expect(saved.doc?.pages[0].strokes.map(({ id }) => id)).toEqual(["s1", "s2"]);
    expect(f.copies.size).toBe(0);
  });

  it("bounds close attempts and keeps the latest edits in a separate notebook", async () => {
    const f = fixture();
    let edit = 0;
    f.edit("Initial edit.\n");
    f.afterCompare(async () => f.edit(`Edit during save ${++edit}.\n`));
    await f.view.onClose();
    expect(f.process).toHaveBeenCalledTimes(3);
    expect(parseInkFile(f.contents(), 1024).body).toContain("Edit during save 2");
    expect(parseInkFile([...f.copies.values()][0], 1024).body).toContain("Edit during save 3");
    expect(notices).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("kept changing") }),
    );
  });

  it("recovers dirty text on a conflicting close without changing either existing file", async () => {
    const f = fixture();
    const external = notebookFile("External prose.\n");
    const existingRecovery = notebookFile("Earlier recovery.\n");
    f.copies.set("Physics (recovered).notebook.md", existingRecovery);
    f.edit("Conflicting local prose.\n");
    f.delay(async () => f.externalEdit(external));
    await f.view.onClose();
    expect(f.contents()).toBe(external);
    expect(f.copies.get("Physics (recovered).notebook.md")).toBe(existingRecovery);
    expect(parseInkFile(f.copies.get("Physics (recovered) 1.notebook.md")!, 1024).body).toContain(
      "Conflicting local prose",
    );
  });

  it("keeps a failed closing save dirty and lets the recovery copy be retried after close", async () => {
    const f = fixture();
    const original = f.contents();
    f.edit("Local prose to recover.\n");
    f.fail(true);
    await f.view.save(true);
    expect(f.contents()).toBe(original);
    expect(parseInkFile(f.view.getViewData(), 1024).body).toContain("Local prose to recover");
    f.failRecovery(true);
    await f.view.onClose();
    expect(f.contents()).toBe(original);
    expect(f.copies.size).toBe(0);
    expect(hasNotebookRecoveries(f.view.app)).toBe(true);
    expect(notices).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining("only in memory") }),
    );
    f.failRecovery(false);
    await saveNotebookRecoveries(f.view.app);
    expect(hasNotebookRecoveries(f.view.app)).toBe(false);
    expect(parseInkFile([...f.copies.values()][0], 1024).body).toContain("Local prose to recover");
  });
});

describe("saving while the pen writes", () => {
  // FineNotes#1: a save mid-stroke stalls the main thread, and on iPadOS 17
  // the pen's movement during the stall is drawn as a straight line.
  let clock = 0;
  let saves = 0;

  beforeEach(() => {
    vi.useFakeTimers();
    clock = 0;
    saves = 0;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function pen(view: View): (down: boolean) => void {
    return (down) => (view as unknown as { penActivity(d: boolean): void }).penActivity(down);
  }

  function viewWithPendingEdit(): View {
    const loaded = notebookFile();
    const view = openView(
      100,
      {},
      {
        vault: {
          process: (_file: TFile, update: (text: string) => string) => {
            const saved = update(loaded);
            saves++;
            return Promise.resolve(saved);
          },
        },
      },
    );
    view.setViewData(loaded, true);
    Object.assign(view, { noteBody: "Edited prose.\n" });
    return view;
  }

  it("saves at once when the pen is not writing", async () => {
    const view = viewWithPendingEdit();
    await view.save();
    expect(saves).toBe(1);
  });

  it("puts a save off until the pen has been up a second", async () => {
    const view = viewWithPendingEdit();
    const set = pen(view);
    set(true);
    await view.save();
    expect(saves).toBe(0);
    clock = 500;
    set(false);
    await view.save();
    expect(saves).toBe(0);
    clock = 1500;
    await vi.advanceTimersByTimeAsync(1000);
    expect(saves).toBe(1);
  });

  it("does not make the waiting save if the pen comes back down in time", async () => {
    const view = viewWithPendingEdit();
    const set = pen(view);
    set(true);
    await view.save();
    clock = 100;
    set(false);
    await vi.advanceTimersByTimeAsync(400);
    clock = 500;
    set(true);
    await vi.advanceTimersByTimeAsync(2000);
    expect(saves).toBe(0);
  });

  it("makes a long-waiting save at a lift, between strokes", async () => {
    const view = viewWithPendingEdit();
    const set = pen(view);
    set(true);
    await view.save();
    clock = 25_000;
    set(false);
    // The save starts at the lift; it reaches Obsidian a few promise steps on.
    await vi.advanceTimersByTimeAsync(0);
    expect(saves).toBe(1);
  });

  it("lets go if the pen's lift never arrives", async () => {
    const view = viewWithPendingEdit();
    pen(view)(true);
    await view.save();
    expect(saves).toBe(0);
    clock = 20_000;
    await vi.advanceTimersByTimeAsync(20_000);
    expect(saves).toBe(1);
  });

  it("never holds a save that clears the view", async () => {
    const view = viewWithPendingEdit();
    pen(view)(true);
    await view.save(true);
    expect(saves).toBe(1);
  });
});
