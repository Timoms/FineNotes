import type { App, TFile } from "obsidian";
import type { ImportResult } from "../../src/import/import-notebook";
import type {
  NotebookImportCandidate,
  NotebookImportFileSelection,
  NotebookImportFile,
  NotebookImportJob,
  NotebookImportOpenAction,
} from "../../src/sdk";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { xopp } from "../import/xournal-builders";

const state = vi.hoisted(() => ({
  pdfResult: null as ImportResult | null,
  isPdf: true,
  saveAttachment: vi.fn(),
}));

vi.mock("obsidian", async () => {
  const fake = await import("../fakes/obsidian");
  return {
    ...fake,
    FuzzySuggestModal: class extends fake.Modal {
      setPlaceholder(): void {}
    },
  };
});
vi.mock("../../src/import/pdf", () => ({
  isPdf: () => state.isPdf,
  readPdf: () => state.pdfResult,
}));
vi.mock("../../src/view/pdf-reading", () => ({
  readPdfPages: async () => ({ pages: [], madeBy: undefined }),
}));
vi.mock("../../src/view/image-import", () => ({
  saveImageAttachment: (...args: unknown[]) => state.saveAttachment(...args),
}));

const { emptyDocument } = await import("../../src/model/document");
const { ImportNotebookModal } = await import("../../src/view/import-notebook-modal");
const { runNotebookImport, selectFiles, selectSingleFormat, selectArchiveFormat, visitBackup } =
  await import("../../src/plugins/notebook-import");
const { FakeEl, Modal, Setting, notices } = await import("../fakes/obsidian");

type Subject = {
  run(files: readonly { name: string; read: () => Promise<ArrayBuffer> }[]): Promise<void>;
  save(result: ImportResult): Promise<TFile>;
  pickerDialogs: Set<{ close(): void }>;
  listenForDrops(zone: HTMLElement): void;
  selectedFiles(files: readonly File[], reportRefused: boolean): File[];
  showPicker(): void;
};

function result(attachments = 0): ImportResult {
  return {
    source: "pdf",
    title: "Lecture",
    doc: emptyDocument(),
    attachments: Array.from({ length: attachments }, (_, index) => ({
      name: `page-${index + 1}.png`,
      bytes: new Uint8Array([index]),
      mime: "image/png",
    })),
    warnings: [],
  };
}

function savedFile(path: string): TFile {
  return { path, name: path.split("/").at(-1) } as TFile;
}

function setup(
  current: () => boolean = () => true,
  run: (job: NotebookImportJob) => Promise<void> = runNotebookImport,
  select: (files: readonly NotebookImportCandidate[]) => NotebookImportFileSelection = selectFiles,
) {
  const trashFile = vi.fn(async () => undefined);
  const files = new Map<string, TFile>();
  const create = vi.fn(async (path: string, _content: string) => {
    const file = savedFile(path);
    files.set(path, file);
    return file;
  });
  const open = vi.fn(async () => undefined);
  const getFiles = vi.fn((): TFile[] => []);
  const getFileByPath = vi.fn((path: string) => files.get(path) ?? null);
  const app = {
    vault: {
      getFolderByPath: () => ({ children: [...files.values()] }),
      getFileByPath,
      getRoot: () => ({ children: [] }),
      getFiles,
      createFolder: vi.fn(async () => undefined),
      create,
    },
    fileManager: { trashFile },
  } as unknown as App;
  const modal = new ImportNotebookModal(app, {
    current,
    run,
    selectFiles: select,
    folder: "Notes",
    ownFolder: false,
    open,
  });
  return {
    app,
    modal,
    subject: modal as unknown as Subject,
    trashFile,
    create,
    open,
    getFiles,
    files,
  };
}

beforeEach(() => {
  Setting.created.length = 0;
  notices.length = 0;
  state.pdfResult = null;
  state.isPdf = true;
  state.saveAttachment.mockReset();
});

describe("notebook import saving", () => {
  it.each([false, true])(
    "coordinates overlapping dialogs with second save cancelled = %s",
    async (cancel) => {
      const { app, subject, create, files, open } = setup();
      let current = true;
      const other = new ImportNotebookModal(app, {
        current: () => current,
        run: runNotebookImport,
        selectFiles,
        folder: "Notes",
        ownFolder: false,
        open,
      }) as unknown as Subject;
      const persist = create.getMockImplementation()!;
      let releaseFirst!: () => void;
      const writing = new Promise<void>((resolve) => (releaseFirst = resolve));
      create.mockImplementationOnce(async (path, content) => {
        await writing;
        return persist(path, content);
      });
      const first = subject.save(result());
      await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
      const second = other.save(result());
      await Promise.resolve();
      current = !cancel;
      releaseFirst();
      if (cancel) {
        await expect(second).rejects.toMatchObject({ name: "AbortError" });
        await expect(first).resolves.toMatchObject({ path: "Notes/Lecture.notebook.md" });
        expect(files.size).toBe(1);
        return;
      }
      const saved = await Promise.all([first, second]);

      expect(saved.map((file) => file.path)).toEqual([
        "Notes/Lecture.notebook.md",
        "Notes/Lecture 1.notebook.md",
      ]);
      expect(files.size).toBe(2);
    },
  );

  it("trashes attachments when the notebook file cannot be created", async () => {
    const first = savedFile("Notes/page-1.png");
    const second = savedFile("Notes/page-2.png");
    state.saveAttachment.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const { subject, trashFile, create, files } = setup();
    files.set(first.path, first);
    files.set(second.path, second);
    create.mockRejectedValueOnce(new Error("Disk full"));

    await expect(subject.save(result(2))).rejects.toThrow("Disk full");

    expect(trashFile).toHaveBeenNthCalledWith(1, second);
    expect(trashFile).toHaveBeenNthCalledWith(2, first);
  });

  it("continues queued notebook writes after a failed save", async () => {
    const { subject, create, files } = setup();
    create.mockRejectedValueOnce(new Error("Disk full"));
    const failed = subject.save(result());
    const next = subject.save(result());

    await expect(failed).rejects.toThrow("Disk full");
    await expect(next).resolves.toMatchObject({ path: "Notes/Lecture.notebook.md" });
    expect(files.size).toBe(1);
  });

  it("rolls back staged attachments if a later attachment cannot be written", async () => {
    const first = savedFile("Notes/page-1.png");
    state.saveAttachment.mockResolvedValueOnce(first).mockRejectedValueOnce(new Error("Disk full"));
    const { subject, trashFile, create, files } = setup();
    files.set(first.path, first);
    await expect(subject.save(result(2))).rejects.toThrow("Disk full");
    expect(trashFile).toHaveBeenCalledExactlyOnceWith(first);
    expect(create).not.toHaveBeenCalled();
  });

  it("reports both the write error and any staged-attachment cleanup error", async () => {
    const first = savedFile("Notes/page-1.png");
    state.saveAttachment.mockResolvedValueOnce(first).mockRejectedValueOnce(new Error("Disk full"));
    const { subject, trashFile, create, files } = setup();
    files.set(first.path, first);
    trashFile.mockRejectedValueOnce(new Error("Trash unavailable"));
    await expect(subject.save(result(2))).rejects.toThrow(
      "Disk full Cleanup also failed (Trash unavailable).",
    );
    expect(trashFile).toHaveBeenCalledExactlyOnceWith(first);
    expect(create).not.toHaveBeenCalled();
  });

  it("leaves externally replaced or moved attachments alone when the notebook save fails", async () => {
    const first = savedFile("Notes/page-1.png");
    const second = savedFile("Notes/page-2.png");
    const { subject, trashFile, create, files } = setup();
    files.set(first.path, first);
    files.set(second.path, second);
    state.saveAttachment.mockResolvedValueOnce(first).mockResolvedValueOnce(second);
    const replacement = savedFile(first.path);
    create.mockImplementationOnce(async () => {
      files.set(first.path, replacement);
      files.delete(second.path);
      (second as { path: string }).path = "Notes/moved.png";
      files.set(second.path, second);
      throw new Error("Disk full");
    });

    await expect(subject.save(result(2))).rejects.toThrow("Disk full");

    expect(trashFile).not.toHaveBeenCalled();
    expect(files.get(first.path)).toBe(replacement);
    expect(files.get(second.path)).toBe(second);
  });

  it("does not save a PDF when the dialog closes while the file is being read", async () => {
    state.pdfResult = result();
    const { modal, subject, create } = setup();
    let finishRead!: (bytes: ArrayBuffer) => void;
    const reading = new Promise<ArrayBuffer>((resolve) => {
      finishRead = resolve;
    });
    const task = subject.run([{ name: "Lecture.pdf", read: () => reading }]);
    modal.onClose();
    finishRead(new Uint8Array([1]).buffer);
    await task;
    expect(create).not.toHaveBeenCalled();
  });

  it("does not save a PDF when the import plugin stops during reading", async () => {
    state.pdfResult = result();
    let active = true;
    const { subject, create } = setup(() => active);
    let finishRead!: (bytes: ArrayBuffer) => void;
    const reading = new Promise<ArrayBuffer>((resolve) => {
      finishRead = resolve;
    });
    const task = subject.run([{ name: "Lecture.pdf", read: () => reading }]);
    active = false;
    finishRead(new Uint8Array([1]).buffer);
    await task;
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects a repeated PDF save and a retained file job", async () => {
    state.pdfResult = result();
    let held!: NotebookImportFile;
    const run = async (job: NotebookImportJob) => {
      held = (await job.read(0))!;
      expect(await held.convertPdf()).toBe(1);
      await held.savePdf(0);
      await expect(held.savePdf(0)).rejects.toThrow("unavailable");
    };
    const { subject, create } = setup(() => true, run);
    await subject.run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }]);
    await held.savePdf(0);
    expect(create).toHaveBeenCalledOnce();
  });

  it("reports a PDF write failure as a save failure", async () => {
    state.pdfResult = result();
    const { modal, subject } = setup();
    vi.spyOn(subject, "save").mockRejectedValue(new Error("Read-only vault"));

    await subject.run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }]);

    expect((modal.titleEl as unknown as { text: string }).text).toBe("Nothing was imported");
    expect(Setting.created[0]?.nameEl.text).toBe("Lecture");
    expect(Setting.created[0]?.descEl.text).toContain("could not be saved (Read-only vault)");
  });

  it("waits for a detached PDF save to finish after cancellation during attachment staging", async () => {
    state.pdfResult = result(1);
    let attach!: (file: TFile) => void;
    state.saveAttachment.mockReturnValue(
      new Promise<TFile>((resolve) => {
        attach = resolve;
      }),
    );
    const { modal, subject, create, trashFile } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        expect(await file.convertPdf()).toBe(1);
        void file.savePdf(0);
        expect(() => job.summary()).toThrow("unavailable");
        await expect(file.savePdf(0)).rejects.toThrow("unavailable");
      },
    );
    let finished = false;
    const task = subject
      .run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }])
      .then(() => {
        finished = true;
      });
    await vi.waitFor(() => expect(state.saveAttachment).toHaveBeenCalledOnce());
    modal.onClose();
    expect(finished).toBe(false);
    expect(create).not.toHaveBeenCalled();
    attach({ path: "Notes/page-1.png" } as TFile);
    await task;
    expect(create).toHaveBeenCalledOnce();
    expect(trashFile).not.toHaveBeenCalled();
    expect(notices).toContain("Import stopped. 1 notebook was imported.");
  });

  it("reports a converted notebook that the plugin did not save", async () => {
    state.isPdf = false;
    const { modal, subject, create } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        await file.convertNotebook(
          selectSingleFormat,
          selectArchiveFormat,
          visitBackup,
          async () => {},
        );
        expect(job.summary().resultCount).toBe(0);
        job.present("Nothing was imported", [], { open: () => {}, more: () => {} });
      },
    );
    const bytes = xopp([{}]);
    await subject.run([
      { name: "Test.xopp", read: async () => bytes.slice().buffer as ArrayBuffer },
    ]);
    expect(create).not.toHaveBeenCalled();
    expect((modal.titleEl as unknown as { text: string }).text).toBe("Nothing was imported");
    expect(Setting.created[0]?.descEl.text).toContain("The imported notebook was not saved");
  });

  it("waits for a detached save before reporting the converted notebook", async () => {
    state.isPdf = false;
    const { subject } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        await file.convertNotebook(
          selectSingleFormat,
          selectArchiveFormat,
          visitBackup,
          async (result) => {
            void result.save();
          },
        );
        expect(job.summary().resultCount).toBe(1);
        job.present("Imported", ["Xournal"], { open: () => {}, more: () => {} });
      },
    );
    let resolveSave!: (file: TFile) => void;
    const pending = new Promise<TFile>((resolve) => {
      resolveSave = resolve;
    });
    const save = vi.spyOn(subject, "save").mockReturnValue(pending);
    const bytes = xopp([{}]);
    let finished = false;
    const task = subject
      .run([{ name: "Test.xopp", read: async () => bytes.slice().buffer as ArrayBuffer }])
      .then(() => {
        finished = true;
      });
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(finished).toBe(false);
    resolveSave({ path: "Notes/Test.notebook.md" } as TFile);
    await task;
    expect(finished).toBe(true);
  });

  it("reports a saved notebook if the dialog closes during a detached save", async () => {
    state.isPdf = false;
    const { modal, subject } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        await file.convertNotebook(
          selectSingleFormat,
          selectArchiveFormat,
          visitBackup,
          async (result) => {
            void result.save();
          },
        );
      },
    );
    let resolveSave!: (file: TFile) => void;
    const pending = new Promise<TFile>((resolve) => {
      resolveSave = resolve;
    });
    const save = vi.spyOn(subject, "save").mockReturnValue(pending);
    const bytes = xopp([{}]);
    const task = subject.run([
      { name: "Test.xopp", read: async () => bytes.slice().buffer as ArrayBuffer },
    ]);
    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    modal.onClose();
    resolveSave({ path: "Notes/Test.notebook.md" } as TFile);
    await task;
    expect(notices).toContain("Import stopped. 1 notebook was imported.");
  });

  it("does not repeat a detached save when a handler calls it twice", async () => {
    state.isPdf = false;
    const { subject } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        await file.convertNotebook(
          selectSingleFormat,
          selectArchiveFormat,
          visitBackup,
          async (result) => {
            void result.save();
            void result.save();
          },
        );
        expect(job.summary().resultCount).toBe(1);
        job.present("Imported", ["Xournal"], { open: () => {}, more: () => {} });
      },
    );
    const save = vi
      .spyOn(subject, "save")
      .mockResolvedValue({ path: "Notes/Test.notebook.md" } as TFile);
    const bytes = xopp([{}]);
    await subject.run([
      { name: "Test.xopp", read: async () => bytes.slice().buffer as ArrayBuffer },
    ]);
    expect(save).toHaveBeenCalledOnce();
  });

  it("reports a detached save failure without counting a notebook", async () => {
    state.isPdf = false;
    const { subject } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        await file.convertNotebook(
          selectSingleFormat,
          selectArchiveFormat,
          visitBackup,
          async (result) => {
            void result.save();
          },
        );
        expect(job.summary().resultCount).toBe(0);
        job.present("Nothing was imported", [], { open: () => {}, more: () => {} });
      },
    );
    vi.spyOn(subject, "save").mockRejectedValue(new Error("Disk full"));
    const bytes = xopp([{}]);
    await subject.run([
      { name: "Test.xopp", read: async () => bytes.slice().buffer as ArrayBuffer },
    ]);
    expect(
      Setting.created.some((row) => row.descEl.text.includes("could not be saved (Disk full)")),
    ).toBe(true);
  });

  it("reports a handler error without hiding a notebook already saved", async () => {
    state.isPdf = false;
    const { subject } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        await file.convertNotebook(
          selectSingleFormat,
          selectArchiveFormat,
          visitBackup,
          async (result) => {
            void result.save();
            throw new Error("Handler failed");
          },
        );
        expect(job.summary().resultCount).toBe(1);
        job.present("Imported", ["Xournal"], { open: () => {}, more: () => {} });
      },
    );
    vi.spyOn(subject, "save").mockResolvedValue({ path: "Notes/Test.notebook.md" } as TFile);
    const bytes = xopp([{}]);
    await subject.run([
      { name: "Test.xopp", read: async () => bytes.slice().buffer as ArrayBuffer },
    ]);
    expect(
      Setting.created.some((row) => row.descEl.text.includes("handler failed after saving")),
    ).toBe(true);
  });

  it("shows a stopped state if the plugin does not present its results", async () => {
    const { modal, subject } = setup(
      () => true,
      async () => {},
    );
    await subject.run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }]);
    expect((modal.titleEl as unknown as { text: string }).text).toBe("Import stopped");
  });

  it("expires retained result presentation actions when the handler returns", async () => {
    let retained!: NotebookImportJob;
    const { subject } = setup(
      () => true,
      async (job) => {
        retained = job;
      },
    );
    await subject.run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }]);
    expect(() => retained.summary()).toThrow("unavailable");
    expect(() => retained.present("Imported", [], { open: () => {}, more: () => {} })).toThrow(
      "unavailable",
    );
  });

  it("does not open an imported notebook from a result retained after the plugin stops", async () => {
    state.pdfResult = result();
    let active = true;
    const { subject, open } = setup(() => active);
    await subject.run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }]);
    const button = Setting.created.find((row) => row.buttons.some((item) => item.text === "Open"));
    expect(button).toBeDefined();
    active = false;
    await button!.button("Open").click();
    expect(open).not.toHaveBeenCalled();
  });

  it("opens the selected saved notebook through the plugin result action", async () => {
    state.pdfResult = result();
    const { subject, open } = setup();
    await subject.run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }]);
    const row = Setting.created.find((setting) =>
      setting.buttons.some((item) => item.text === "Open"),
    );
    await row!.button("Open").click();
    expect(open).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledWith(savedFile("Notes/Lecture.notebook.md"));
  });

  it("allows a result action to open its notebook once, after closing the dialog", async () => {
    state.pdfResult = result();
    let held!: NotebookImportOpenAction;
    const { subject, open } = setup(
      () => true,
      async (job) => {
        const file = (await job.read(0))!;
        await file.convertPdf();
        await file.savePdf(0);
        job.present("Imported", ["PDF"], {
          open: (action) => {
            held = action;
            action.open();
            action.close();
            action.open();
            action.open();
          },
          more: () => {},
        });
      },
    );
    await subject.run([{ name: "Lecture.pdf", read: async () => new Uint8Array([1]).buffer }]);
    const row = Setting.created.find((setting) =>
      setting.buttons.some((item) => item.text === "Open"),
    );
    await row!.button("Open").click();
    held.open();
    expect(open).toHaveBeenCalledOnce();
  });

  it("closes child pickers when the import dialog closes", () => {
    const { modal, subject } = setup();
    const close = vi.fn();
    subject.pickerDialogs.add({ close });
    modal.onClose();
    expect(close).toHaveBeenCalledOnce();
    expect(subject.pickerDialogs.size).toBe(0);
  });

  it("rejects unsupported files selected by a drop handler", () => {
    const { subject } = setup(
      () => true,
      runNotebookImport,
      () => ({ accepted: [0], refused: "" }),
    );
    const run = vi.spyOn(subject, "run");
    const zone = new FakeEl();
    subject.listenForDrops(zone as unknown as HTMLElement);
    zone.dispatch("drop", {
      dataTransfer: { types: ["Files"], files: [new File(["x"], "photo.png")] },
    });
    expect(run).not.toHaveBeenCalled();
  });

  it("filters system picker files through the plugin without unsupported-file notices", () => {
    const { subject } = setup();
    const pdf = new File(["pdf"], "Lecture.pdf");
    const other = new File(["x"], "photo.png");
    expect(subject.selectedFiles([pdf, other], false)).toEqual([pdf]);
    expect(notices).toEqual([]);
    expect(subject.selectedFiles([pdf, other], true)).toEqual([pdf]);
    expect(notices[0]).toContain("photo.png is not a notebook");
  });

  it("rejects a system picker result after the import plugin stops", () => {
    let active = true;
    const select = vi.fn(selectFiles);
    const { subject } = setup(() => active, runNotebookImport, select);
    active = false;
    expect(subject.selectedFiles([new File(["pdf"], "Lecture.pdf")], false)).toEqual([]);
    expect(select).not.toHaveBeenCalled();
  });

  it("offers only supported vault candidates to the plugin picker", () => {
    const select = vi.fn(selectFiles);
    const { modal, subject, getFiles } = setup(() => true, runNotebookImport, select);
    const pdf = { name: "Lecture.pdf", path: "Lecture.pdf" } as TFile;
    getFiles.mockReturnValue([pdf, { name: "private.md", path: "private.md" } as TFile]);
    subject.showPicker();
    const content = modal.contentEl as unknown as InstanceType<typeof FakeEl>;
    content.find("finenotes-x-import-row")!.dispatch("click");
    const picker = Modal.made.at(-1) as unknown as { getItems(): TFile[] };
    expect(picker.getItems()).toEqual([pdf]);
    expect(select).toHaveBeenCalledWith([{ name: "Lecture.pdf", supported: true }]);
    modal.onClose();
  });
});
