import { beforeEach, expect, it, vi } from "vitest";
import { TFile, WorkspaceLeaf } from "./fake-obsidian";
import type * as PdfPages from "../../src/view/pdf-pages";
import type * as ImageImport from "../../src/view/image-import";

const state = vi.hoisted(() => ({
  measure: vi.fn(),
  insert: null as ((pages: number[]) => Promise<boolean>) | null,
  opened: vi.fn(),
  closed: vi.fn(),
  pickFile: vi.fn(),
  saveAttachment: vi.fn(),
  pickVault: null as ((file: { path: string }) => void) | null,
}));
vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/pdf-pages", async (original) => ({
  ...(await original<typeof PdfPages>()),
  measurePdfPages: state.measure,
}));
vi.mock("../../src/view/image-import", async (original) => ({
  ...(await original<typeof ImageImport>()),
  pickImageFile: state.pickFile,
  saveImageAttachment: state.saveAttachment,
}));
vi.mock("../../src/view/pdf-import-modal", () => ({
  PdfImportModal: class {
    constructor(
      _app: unknown,
      _name: string,
      _total: number,
      insert: (pages: number[]) => Promise<boolean>,
      _run: unknown,
      _current: () => boolean,
      private readonly onClose: () => void,
    ) {
      state.insert = insert;
    }
    open(): void {
      state.opened();
    }
    close(): void {
      state.closed();
      this.onClose();
    }
  },
  VaultPdfSuggestModal: class {
    constructor(
      _app: unknown,
      pick: (file: { path: string }) => void,
      private readonly onClose: () => void,
    ) {
      state.pickVault = pick;
    }
    open(): void {}
    close(): void {
      state.closed();
      this.onClose();
    }
  },
}));
const { InkView } = await import("../../src/view/ink-view");
const { DEFAULT_SETTINGS } = await import("../../src/settings");
const { preparePdfImport, insertPdfPages } = await import("../../src/plugins/notebook-import");

function setup() {
  const view = new InkView(new WorkspaceLeaf({}) as never, { settings: DEFAULT_SETTINGS } as never);
  const surface = { document: {}, applyCommand: vi.fn() };
  const internal = view as unknown as {
    file: TFile;
    surface: typeof surface;
    isProtected(): boolean;
    preparePdfImport(read: () => Promise<ArrayBuffer>, name: string): Promise<void>;
    insertScans(items: unknown[], label: string, current: () => boolean): Promise<boolean>;
    importPdfFile(file: File): Promise<void>;
  };
  internal.file = new TFile("Disposable.notebook.md");
  internal.surface = surface;
  vi.spyOn(internal, "isProtected").mockReturnValue(false);
  const insertScans = vi.spyOn(internal, "insertScans").mockResolvedValue(true);
  const registration = view.registerPdfImporter(() => true, {
    prepare: preparePdfImport,
    insert: insertPdfPages,
  });
  return { view, internal, surface, insertScans, registration };
}

beforeEach(() => {
  state.measure.mockReset();
  state.measure.mockResolvedValue([{ width: 100, height: 200 }]);
  state.insert = null;
  state.opened.mockReset();
  state.closed.mockReset();
  state.pickFile.mockReset();
  state.saveAttachment.mockReset();
  state.pickVault = null;
});

it("stops before measuring when the same view reloads during file reading", async () => {
  const { internal, surface } = setup();
  let finish!: (value: ArrayBuffer) => void;
  const read = new Promise<ArrayBuffer>((resolve) => {
    finish = resolve;
  });
  const task = internal.preparePdfImport(() => read, "test.pdf");
  surface.document = {};
  finish(new ArrayBuffer(4));
  await task;
  expect(state.measure).not.toHaveBeenCalled();
  expect(state.opened).not.toHaveBeenCalled();
});

it("does not open a dialog when the notebook reloads during measurement", async () => {
  const { internal, surface } = setup();
  let finish!: (pages: Array<{ width: number; height: number }>) => void;
  state.measure.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const task = internal.preparePdfImport(async () => new ArrayBuffer(4), "test.pdf");
  await Promise.resolve();
  surface.document = {};
  finish([{ width: 100, height: 200 }]);
  await task;
  expect(state.opened).not.toHaveBeenCalled();
});

it("refuses insertion into a document reloaded after the PDF dialog opens", async () => {
  const { internal, surface, insertScans } = setup();
  await internal.preparePdfImport(async () => new ArrayBuffer(4), "test.pdf");
  expect(state.opened).toHaveBeenCalledOnce();
  surface.document = {};
  expect(await state.insert?.([0])).toBe(false);
  expect(insertScans).not.toHaveBeenCalled();
});

it("passes the original-document guard through attachment saving", async () => {
  const { internal, surface, insertScans } = setup();
  await internal.preparePdfImport(async () => new ArrayBuffer(4), "test.pdf");
  expect(await state.insert?.([0])).toBe(true);
  const current = insertScans.mock.calls[0][2];
  expect(current()).toBe(true);
  surface.document = {};
  expect(current()).toBe(false);
});

it("does not use a file picked after its notebook reloads", async () => {
  const { view, internal, surface } = setup();
  let finish!: (file: File | null) => void;
  state.pickFile.mockReturnValue(
    new Promise<File | null>((resolve) => {
      finish = resolve;
    }),
  );
  const importFile = vi.spyOn(internal, "importPdfFile").mockResolvedValue();
  view.importPdf();
  surface.document = {};
  finish(new File(["pdf"], "test.pdf"));
  await Promise.resolve();
  expect(importFile).not.toHaveBeenCalled();
});

it("does not use a vault PDF selected after its notebook reloads", () => {
  const { view, surface } = setup();
  const importVault = vi.spyOn(view, "importVaultPdf").mockResolvedValue();
  view.importPdf(true);
  surface.document = {};
  state.pickVault?.({ path: "test.pdf" });
  expect(importVault).not.toHaveBeenCalled();
});

it("closes the vault PDF picker and rejects its choice when the plugin stops", () => {
  const { view, registration } = setup();
  const importVault = vi.spyOn(view, "importVaultPdf").mockResolvedValue();
  view.importPdf(true);
  registration.dispose();
  expect(state.closed).toHaveBeenCalledOnce();
  state.pickVault?.({ path: "test.pdf" });
  expect(importVault).not.toHaveBeenCalled();
});

it("does not mutate a reloaded document after attachment saving starts", async () => {
  const { internal, surface, insertScans } = setup();
  insertScans.mockRestore();
  let finish!: (file: { path: string }) => void;
  state.saveAttachment.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  await internal.preparePdfImport(async () => new ArrayBuffer(4), "test.pdf");
  const task = state.insert!([0]);
  expect(state.saveAttachment).toHaveBeenCalledOnce();
  surface.document = {};
  finish({ path: "test.pdf" });
  expect(await task).toBe(false);
  expect(surface.applyCommand).not.toHaveBeenCalled();
});

it("closes the PDF dialog and rejects a retained insertion when the plugin stops", async () => {
  const { internal, registration, insertScans } = setup();
  await internal.preparePdfImport(async () => new ArrayBuffer(4), "test.pdf");
  registration.dispose();
  expect(state.closed).toHaveBeenCalledOnce();
  expect(await state.insert?.([0])).toBe(false);
  expect(insertScans).not.toHaveBeenCalled();
});
