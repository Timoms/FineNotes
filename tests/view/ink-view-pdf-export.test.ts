import { beforeEach, describe, expect, it, vi } from "vitest";
import { TFile, WorkspaceLeaf, notices, resetFakes } from "./fake-obsidian";
import type { PdfExportJob } from "../../src/sdk";

interface ExportHost {
  onClosed?: () => void;
  export: (
    pages: readonly number[],
    onProgress: (done: number, total: number) => void,
    cancelled: () => boolean,
  ) => Promise<{ path: string; name: string; bytes: ArrayBuffer }>;
}

const state = vi.hoisted(() => ({
  hosts: [] as ExportHost[],
  failAfterFirstChunk: false,
  afterFirstChunk: null as (() => void) | null,
  closed: 0,
  measuring: null as Promise<unknown[]> | null,
}));

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/export-modal", () => ({
  ExportPdfModal: class {
    constructor(
      _app: unknown,
      private readonly host: ExportHost,
    ) {
      state.hosts.push(host);
    }
    open(): void {}
    close(): void {
      state.closed++;
      this.host.onClosed?.();
    }
  },
}));
vi.mock("../../src/view/pdf-export", () => ({
  exportPagesToPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  paintPagePreview: vi.fn(),
  writePagesToPdf: async (
    _pages: unknown,
    _sources: unknown,
    _options: unknown,
    write: (chunk: Uint8Array) => Promise<void>,
  ) => {
    await write(new Uint8Array([1]));
    state.afterFirstChunk?.();
    if (state.failAfterFirstChunk) throw new Error("Encoding failed");
    await write(new Uint8Array([2]));
    await write(new Uint8Array([3]));
  },
}));
vi.mock("../../src/view/pdf-reading", () => ({
  measurePdfPages: () => state.measuring ?? Promise.resolve([{}]),
}));

const { InkView } = await import("../../src/view/ink-view");
const { DEFAULT_SETTINGS } = await import("../../src/settings");
const { pdfExportHandler } = await import("../../src/plugins/notebook-export");
const { exportPagesToPdf } = await import("../../src/view/pdf-export");
const { VaultPaperLibrary } = await import("../../src/view/paper-library-host");

function setup(run: (job: PdfExportJob) => Promise<void> = pdfExportHandler.run) {
  const stored = new Map<string, number[]>();
  const files = new Map<string, TFile>();
  const createBinary = vi.fn(async (path: string, buffer: ArrayBuffer) => {
    const file = new TFile(path, buffer.byteLength);
    files.set(path, file);
    stored.set(path, Array.from(new Uint8Array(buffer)));
    return file;
  });
  const appendBinary = vi.fn(async (file: TFile, buffer: ArrayBuffer) => {
    stored.set(file.path, [...(stored.get(file.path) ?? []), ...new Uint8Array(buffer)]);
  });
  const rename = vi.fn(async (file: TFile, path: string) => {
    const bytes = stored.get(file.path) ?? [];
    files.delete(file.path);
    stored.delete(file.path);
    (file as unknown as { path: string }).path = path;
    files.set(path, file);
    stored.set(path, bytes);
  });
  const readBinary = vi.fn(
    async (file: TFile) => new Uint8Array(stored.get(file.path) ?? []).buffer,
  );
  const trashFile = vi.fn(async (file: TFile) => {
    files.delete(file.path);
    stored.delete(file.path);
  });
  const app = {
    vault: {
      getRoot: () => ({ children: [...files.values()] }),
      getFolderByPath: () => null,
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      getFileByPath: (path: string) => files.get(path) ?? null,
      createFolder: vi.fn(async () => undefined),
      createBinary,
      appendBinary,
      rename,
      readBinary,
    },
    fileManager: { trashFile },
  };
  const plugin = {
    settings: { ...DEFAULT_SETTINGS },
  };
  const view = new InkView(new WorkspaceLeaf(app) as never, plugin as never);
  const note = new TFile("Lecture.notebook.md");
  note.parent = { path: "", children: [note] };
  (view as unknown as { file: TFile }).file = note;
  const registration = view.registerPdfExporter(() => true, { ...pdfExportHandler, run });
  view.exportPdf();
  const host = state.hosts.at(-1);
  if (!host) throw new Error("Export dialog did not open");
  return {
    host,
    view,
    registration,
    createBinary,
    appendBinary,
    rename,
    readBinary,
    trashFile,
    stored,
    files,
  };
}

beforeEach(() => {
  state.hosts.length = 0;
  state.failAfterFirstChunk = false;
  state.afterFirstChunk = null;
  state.closed = 0;
  state.measuring = null;
  resetFakes();
});

describe("page as template PDF", () => {
  it.each(["plugin", "document", "page"] as const)(
    "does not save a rendered template after the %s changes",
    async (change) => {
      const { view } = setup();
      let live = true;
      let finish!: (pdf: Uint8Array) => void;
      vi.mocked(exportPagesToPdf).mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            finish = resolve;
          }),
      );
      const addPdf = vi.fn(async () => true);
      Object.assign(view, {
        surface: { document: view.document },
        paperLibrary: () => ({ addPdf }),
        pluginTemplatePage: () => 0,
        previewSources: () => ({}),
      });
      const exporting = view.savePluginPageTemplate("v", 0, "page", () => live);
      if (change === "plugin") live = false;
      if (change === "document") Object.assign(view, { doc: { pages: [] } });
      if (change === "page") view.document.pages.length = 0;
      finish(new Uint8Array([37, 80, 68, 70]));
      await exporting;
      expect(addPdf).not.toHaveBeenCalled();
      expect(notices).toHaveLength(1);
    },
  );

  it("saves the current source page using its title and the PDF bytes", async () => {
    const { view } = setup();
    view.document.pages[0].title = "Disposable lecture page";
    const addPdf = vi.fn(async () => true);
    Object.assign(view, {
      surface: { document: view.document },
      paperLibrary: () => ({ addPdf }),
      pluginTemplatePage: () => 0,
      previewSources: () => ({}),
    });
    await view.savePluginPageTemplate("v", 0, "page", () => true);
    expect(addPdf).toHaveBeenCalledExactlyOnceWith(
      new Uint8Array([37, 80, 68, 70]),
      "Disposable lecture page",
      expect.any(Function),
    );
  });

  it("rechecks the source after measuring the PDF and before creating the library file", async () => {
    let live = true;
    let finish!: (pages: unknown[]) => void;
    state.measuring = new Promise((resolve) => {
      finish = resolve;
    });
    const createBinary = vi.fn();
    const library = new VaultPaperLibrary(
      { vault: { createBinary } } as never,
      () => "Templates",
      () => {},
    );
    const sending = library.addPdf(
      new TextEncoder().encode("%PDF-1.7"),
      "Disposable lesson",
      () => live,
    );
    live = false;
    finish([{}]);
    await expect(sending).resolves.toBe(false);
    expect(createBinary).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
  });
});

describe("ordinary-page PDF export", () => {
  it("unregisters a dismissed export dialog before the plugin stops", () => {
    const { host, registration } = setup();
    host.onClosed?.();
    registration.dispose();
    expect(state.closed).toBe(0);
  });

  it("appends rendered chunks and reads the completed file once for sharing", async () => {
    const { host, createBinary, appendBinary, rename, readBinary, stored } = setup();

    const saved = await host.export([0], vi.fn(), () => false);

    expect(createBinary).toHaveBeenCalledTimes(1);
    expect(appendBinary).toHaveBeenCalledTimes(2);
    expect(rename).toHaveBeenCalledTimes(1);
    expect(readBinary).toHaveBeenCalledTimes(1);
    expect(stored.get(saved.path)).toEqual([1, 2, 3]);
    expect(Array.from(new Uint8Array(saved.bytes))).toEqual([1, 2, 3]);
  });

  it("uses the PDF composer for pages with PDF backdrops", async () => {
    const { host, view, createBinary, rename } = setup();
    view.document.pages[0].backdrop = { kind: "pdf", path: "Slides.pdf", page: 0 };
    const saved = await host.export([0], vi.fn(), () => false);
    expect(Array.from(new Uint8Array(saved.bytes))).toEqual([37, 80, 68, 70]);
    expect(createBinary).toHaveBeenCalledOnce();
    expect(rename).not.toHaveBeenCalled();
  });

  it.each(["streamed", "composed"] as const)(
    "keeps separate output when two %s exports write concurrently",
    async (kind) => {
      const { host, view, createBinary, stored } = setup();
      if (kind === "composed")
        view.document.pages[0].backdrop = { kind: "pdf", path: "Slides.pdf", page: 0 };
      const create = createBinary.getMockImplementation()!;
      let releaseFirst!: () => void;
      const pending = new Promise<void>((resolve) => (releaseFirst = resolve));
      createBinary.mockImplementationOnce(async (path, bytes) => {
        await pending;
        return create(path, bytes);
      });
      const first = host.export([0], vi.fn(), () => false);
      await vi.waitFor(() => expect(createBinary).toHaveBeenCalledOnce());
      const second = await host.export([0], vi.fn(), () => false);
      releaseFirst();
      const result = await first;

      expect(createBinary.mock.calls[0][0]).not.toBe(createBinary.mock.calls[1][0]);
      expect(result.path).not.toBe(second.path);
      const expected = kind === "streamed" ? [1, 2, 3] : [37, 80, 68, 70];
      expect(stored.get(result.path)).toEqual(expected);
      expect(stored.get(second.path)).toEqual(expected);
    },
  );

  it("keeps an occupied destination byte-for-byte and retries publishing a complete PDF", async () => {
    const { host, rename, files, stored } = setup();
    rename.mockImplementationOnce(async (_file, path) => {
      files.set(path, new TFile(path));
      stored.set(path, [99]);
      throw new Error("Destination file already exists!");
    });
    const saved = await host.export([0], vi.fn(), () => false);
    const existing = rename.mock.calls[0][1];

    expect(saved.path).not.toBe(existing);
    expect(stored.get(existing)).toEqual([99]);
    expect(stored.get(saved.path)).toEqual([1, 2, 3]);
  });

  it("leaves a replacement at the partial path untouched", async () => {
    const { host, files, stored, trashFile } = setup();
    state.afterFirstChunk = () => {
      const path = [...stored.keys()][0];
      files.set(path, new TFile(path));
      stored.set(path, [99]);
    };
    await expect(host.export([0], vi.fn(), () => false)).rejects.toThrow("partial PDF");

    expect([...stored.values()]).toEqual([[99]]);
    expect(trashFile).not.toHaveBeenCalled();
  });

  it("preserves a completed PDF when sharing bytes cannot be read", async () => {
    const { host, readBinary, trashFile, stored } = setup();
    readBinary.mockRejectedValueOnce(new Error("Read failed"));
    await expect(host.export([0], vi.fn(), () => false)).rejects.toThrow("Read failed");

    expect([...stored.keys()]).toEqual(["Lecture.pdf"]);
    expect(stored.get("Lecture.pdf")).toEqual([1, 2, 3]);
    expect(trashFile).not.toHaveBeenCalled();
  });

  it("does not start an export after the view changes notebooks", async () => {
    const { host, view, createBinary } = setup();
    (view as unknown as { file: TFile }).file = new TFile("Other.notebook.md");
    await expect(host.export([0], vi.fn(), () => false)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(createBinary).not.toHaveBeenCalled();
  });

  it("removes only the partial export if the view changes during rendering", async () => {
    const { host, view, trashFile, stored } = setup();
    state.afterFirstChunk = () => {
      (view as unknown as { file: TFile }).file = new TFile("Other.notebook.md");
    };
    await expect(host.export([0], vi.fn(), () => false)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(trashFile).toHaveBeenCalledOnce();
    expect(stored.size).toBe(0);
  });

  it("does not run a retained export job after its handler returns", async () => {
    let retained!: PdfExportJob;
    const { host, createBinary } = setup(async (job) => {
      retained = job;
    });
    await expect(host.export([0], vi.fn(), () => false)).rejects.toThrow("unavailable");
    expect(retained.current).toBe(false);
    await expect(retained.stream()).rejects.toMatchObject({ name: "AbortError" });
    expect(createBinary).not.toHaveBeenCalled();
  });

  it("cleans up the partial export if the plugin is disabled during rendering", async () => {
    const { host, registration, trashFile, stored } = setup();
    state.afterFirstChunk = () => registration.dispose();
    await expect(host.export([0], vi.fn(), () => false)).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(trashFile).toHaveBeenCalledOnce();
    expect(stored.size).toBe(0);
    expect(state.closed).toBe(1);
  });

  it("trashes a partial streamed file when rendering fails", async () => {
    state.failAfterFirstChunk = true;
    const { host, trashFile, stored } = setup();

    await expect(host.export([0], vi.fn(), () => false)).rejects.toThrow("Encoding failed");

    expect(trashFile).toHaveBeenCalledTimes(1);
    expect(stored.size).toBe(0);
  });
});
