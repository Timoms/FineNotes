import { expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { notebookImportProvider } from "../../src/plugin-host/notebook-import";
import { notebookImportPlugin } from "../../src/plugins/notebook-import";
import type {
  NotebookImportCandidate,
  NotebookImportFileSelection,
  NotebookImportJob,
  PdfImportInsertJob,
  PdfImportReadJob,
} from "../../src/sdk";

it("stops a batch after the current file when the plugin is disabled", async () => {
  let current!: () => boolean;
  let run!: (job: NotebookImportJob) => Promise<void>;
  let select!: (
    files: readonly NotebookImportCandidate[],
  ) => NotebookImportFileSelection | undefined;
  let resume!: () => void;
  const pendingFile = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const read = vi.fn(async () => {
    await pendingFile;
    return null;
  });
  const dispose = vi.fn();
  const host = new PluginHost({
    definitions: [notebookImportPlugin()],
    services: {
      notebookImport: notebookImportProvider(
        (active, callback, choose) => {
          current = active;
          run = callback;
          select = choose;
          return { dispose };
        },
        () => ({ dispose() {} }),
      ),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  await host.start();
  expect(select([{ name: "test.pdf", supported: true }])?.accepted).toEqual([0]);
  const job: NotebookImportJob = {
    get current() {
      return current();
    },
    count: 2,
    name: () => "test.pdf",
    progress: vi.fn(),
    summary: () => ({ resultCount: 0, notebooks: [] }),
    present: vi.fn(),
    read,
    failure: vi.fn(),
  };
  const batch = run(job);
  expect(read).toHaveBeenCalledOnce();
  await host.disable("notebook-import");
  expect(select([{ name: "test.pdf", supported: true }])).toBeUndefined();
  resume();
  await batch;
  expect(read).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  await run(job);
  expect(read).toHaveBeenCalledOnce();
  await host.dispose();
});

it("does not save PDF results if cancellation occurs during conversion", async () => {
  let active = true;
  let finish!: (count: number) => void;
  const converting = new Promise<number>((resolve) => {
    finish = resolve;
  });
  const savePdf = vi.fn(async () => {});
  const { runNotebookImport } = await import("../../src/plugins/notebook-import");
  const task = runNotebookImport({
    get current() {
      return active;
    },
    count: 1,
    name: () => "test.pdf",
    progress: vi.fn(),
    summary: () => ({ resultCount: 0, notebooks: [] }),
    present: vi.fn(),
    read: async () => ({
      pdf: true,
      convertPdf: () => converting,
      savePdf,
      convertNotebook: async () => {},
    }),
    failure: vi.fn(),
  });
  await Promise.resolve();
  active = false;
  finish(1);
  await task;
  expect(savePdf).not.toHaveBeenCalled();
});

it("does not report a late read failure after cancellation", async () => {
  let active = true;
  let fail!: (error: Error) => void;
  const reading = new Promise<never>((_resolve, reject) => {
    fail = reject;
  });
  const failure = vi.fn();
  const present = vi.fn();
  const { runNotebookImport } = await import("../../src/plugins/notebook-import");
  const task = runNotebookImport({
    get current() {
      return active;
    },
    count: 1,
    name: () => "test.pdf",
    progress: vi.fn(),
    read: () => reading,
    failure,
    summary: () => ({ resultCount: 0, notebooks: [] }),
    present,
  });
  active = false;
  fail(new Error("late read failure"));
  await task;
  expect(failure).not.toHaveBeenCalled();
  expect(present).not.toHaveBeenCalled();
});

it("shows the current file before starting a slow read", async () => {
  const events: string[] = [];
  const { runNotebookImport } = await import("../../src/plugins/notebook-import");
  await runNotebookImport({
    current: true,
    count: 1,
    name: () => "folder/Lecture.pdf",
    progress: (message) => events.push(message),
    summary: () => ({ resultCount: 0, notebooks: [] }),
    present: vi.fn(),
    read: async () => {
      events.push("read");
      return null;
    },
    failure: vi.fn(),
  });
  expect(events).toEqual(["Importing Lecture.pdf…", "read"]);
});

it("presents the completed results after all files are processed", async () => {
  const present = vi.fn();
  const { runNotebookImport } = await import("../../src/plugins/notebook-import");
  await runNotebookImport({
    current: true,
    count: 0,
    name: () => "",
    progress: vi.fn(),
    read: async () => null,
    failure: vi.fn(),
    summary: () => ({
      resultCount: 1,
      notebooks: [{ source: "xournal", pages: 2, pictures: 1 }],
    }),
    present,
  });
  expect(present).toHaveBeenCalledWith(
    "Imported 1 notebook",
    ["2 pages · from Xournal++ · 1 picture"],
    expect.objectContaining({ open: expect.any(Function), more: expect.any(Function) }),
  );
});

it("saves converted notebooks in the order supplied by the converter", async () => {
  const saved: number[] = [];
  const { runNotebookImport } = await import("../../src/plugins/notebook-import");
  await runNotebookImport({
    current: true,
    count: 1,
    name: () => "test.pdf",
    progress: vi.fn(),
    summary: () => ({ resultCount: 0, notebooks: [] }),
    present: vi.fn(),
    read: async () => ({
      pdf: false,
      convertPdf: async () => 0,
      savePdf: async () => {},
      convertNotebook: async (_select, _archive, _visit, save) => {
        await save({
          save: async () => {
            saved.push(1);
          },
        });
        await save({
          save: async () => {
            saved.push(2);
          },
        });
      },
    }),
    failure: vi.fn(),
  });
  expect(saved).toEqual([1, 2]);
});

it("checks single-file formats in the existing precedence order", async () => {
  const checked: string[] = [];
  const { runNotebookImport } = await import("../../src/plugins/notebook-import");
  await runNotebookImport({
    current: true,
    count: 1,
    name: () => "test.pdf",
    progress: vi.fn(),
    summary: () => ({ resultCount: 0, notebooks: [] }),
    present: vi.fn(),
    read: async () => ({
      pdf: false,
      convertPdf: async () => 0,
      savePdf: async () => {},
      convertNotebook: async (select) => {
        const chosen = select((format) => {
          checked.push(format);
          return format === "supernote";
        });
        expect(chosen).toBe("supernote");
      },
    }),
    failure: vi.fn(),
  });
  expect(checked).toEqual(["noteful", "xournal", "supernote"]);
});

it("checks archive formats in the existing precedence order", async () => {
  const checked: string[] = [];
  const { runNotebookImport } = await import("../../src/plugins/notebook-import");
  await runNotebookImport({
    current: true,
    count: 1,
    name: () => "test.pdf",
    progress: vi.fn(),
    summary: () => ({ resultCount: 0, notebooks: [] }),
    present: vi.fn(),
    read: async () => ({
      pdf: false,
      convertPdf: async () => 0,
      savePdf: async () => {},
      convertNotebook: async (_single, selectArchive) => {
        const chosen = selectArchive((format) => {
          checked.push(format);
          return format === "saber";
        });
        expect(chosen).toBe("saber");
      },
    }),
    failure: vi.fn(),
  });
  expect(checked).toEqual(["template", "goodnotes", "freenotes", "saber"]);
});

it("stops backup traversal when a packed notebook cancels the job", async () => {
  const { visitBackup } = await import("../../src/plugins/notebook-import");
  let active = true;
  const importPacked = vi.fn(async () => {
    active = false;
  });
  const importFolder = vi.fn(async () => {});
  await visitBackup({
    get current() {
      return active;
    },
    packedCount: 2,
    folderCount: 1,
    importPacked,
    importFolder,
  });
  expect(importPacked).toHaveBeenCalledOnce();
  expect(importFolder).not.toHaveBeenCalled();
});

it("stops PDF preparation before measuring when the plugin is disabled", async () => {
  let current!: () => boolean;
  let run!: (job: PdfImportReadJob) => Promise<void>;
  let finishRead!: () => void;
  const reading = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  const measure = vi.fn(async () => {});
  const choose = vi.fn();
  const finish = vi.fn();
  const dispose = vi.fn();
  const host = new PluginHost({
    definitions: [notebookImportPlugin()],
    services: {
      notebookImport: notebookImportProvider(
        () => ({ dispose() {} }),
        (_view, active, callback) => {
          current = active;
          run = callback.prepare;
          return { dispose };
        },
      ),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  const job: PdfImportReadJob = {
    get current() {
      return current();
    },
    read: () => reading,
    measure,
    choose,
    failure: vi.fn(),
    finish,
  };
  const pending = run(job);
  await host.disable("notebook-import");
  finishRead();
  await pending;
  expect(measure).not.toHaveBeenCalled();
  expect(choose).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  await host.dispose();
});

it("does not present a PDF insertion result after its view ends", async () => {
  const { insertPdfPages } = await import("../../src/plugins/notebook-import");
  let active = true;
  let finishInsert!: (inserted: boolean) => void;
  const pendingInsert = new Promise<boolean>((resolve) => {
    finishInsert = resolve;
  });
  const success = vi.fn();
  const refused = vi.fn();
  const finish = vi.fn();
  const job: PdfImportInsertJob = {
    get current() {
      return active;
    },
    all: false,
    range: "3, 1",
    total: 3,
    invalid: vi.fn(),
    begin: () => true,
    insert: vi.fn(() => pendingInsert),
    success,
    refused,
    failure: vi.fn(),
    finish,
  };
  const task = insertPdfPages(job);
  expect(job.insert).toHaveBeenCalledWith([2, 0]);
  active = false;
  finishInsert(true);
  await task;
  expect(success).not.toHaveBeenCalled();
  expect(refused).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
});
