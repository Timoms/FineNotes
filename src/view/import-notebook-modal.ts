/**
 * The "Import notebook" dialog: pick notebooks from Goodnotes, Notability,
 * Noteful, Xournal++, Saber, reMarkable, Supernote or FreeNotes, or a PDF
 * (from the device or the vault), convert them, save each as a notebook with its
 * attachments, and show what came over. The converting is
 * `import/import-notebook.ts`; this file only reads, writes and shows.
 */

import {
  type App,
  FuzzySuggestModal,
  Modal,
  normalizePath,
  Notice,
  Platform,
  setIcon,
  Setting,
  type TFile,
} from "obsidian";
import {
  IMPORT_EXTENSIONS,
  importNotebooks,
  relinkAttachments,
  type ImportBatch,
  type ImportResult,
} from "../import/import-notebook";
import { isImportFileName, withPageText } from "../import/import-summary";
import {
  cleanTitle,
  joinVaultPath,
  newNoteBody,
  normalizeFolder,
  notebookPaths,
  stripInkSuffix,
} from "../model/new-notebook";
import { buildInkFile } from "../model/serialize";
import { errorMessage } from "../util/errors";
import type {
  NotebookImportCandidate,
  NotebookImportFileSelection,
  NotebookImportJob,
  NotebookImportResultActions,
} from "../sdk";
import { saveImageAttachment } from "./image-import";
import { isPdf, readPdf } from "../import/pdf";
import { readPdfPages } from "./pdf-reading";
import { FolderSuggestModal } from "./folder-suggest";
import { measurePdfPages, rasterizePdfFirstPage } from "./pdf-pages";
import { withNotebookOutput } from "./vault-output";

export interface ImportNotebookOptions {
  current: () => boolean;
  run: (job: NotebookImportJob) => Promise<void>;
  selectFiles: (
    files: readonly NotebookImportCandidate[],
  ) => NotebookImportFileSelection | undefined;
  onClosed?: () => void;
  /** Where new notebooks go (vault-relative, "" for the root). */
  folder: string;
  /** Give each notebook a folder of its own, as "New notebook" does. */
  ownFolder: boolean;
  /** Open a notebook the import wrote. */
  open: (file: TFile) => Promise<void>;
  /** Files already chosen (a template from the vault or a gallery): imported at once. */
  preset?: readonly PickedFile[];
}

/** Whether a drag carries files from outside the app. */
function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes("Files") ?? false;
}

/** A picked file before it is read. */
export interface PickedFile {
  name: string;
  read: () => Promise<ArrayBuffer>;
}
type Picked = PickedFile;

export class ImportNotebookModal extends Modal {
  private busy = false;
  private readonly pickerDialogs = new Set<{ close(): void }>();
  /** Where the notebooks go: the caller's folder, until changed here. */
  private folder: string;
  /** Closed while importing: stop after the notebook being saved. */
  private closed = false;

  constructor(
    app: App,
    private readonly options: ImportNotebookOptions,
  ) {
    super(app);
    this.folder = options.folder;
  }

  override onOpen(): void {
    this.modalEl.addClass("finenotes-x-dialog");
    this.keepDropsInside();
    if (this.options.preset && this.options.preset.length > 0) void this.run(this.options.preset);
    else this.showPicker();
  }

  /**
   * A file let go over the dialog but outside the drop zone does nothing,
   * rather than reaching Obsidian, which would copy it into the vault.
   */
  private keepDropsInside(): void {
    for (const type of ["dragover", "drop"] as const) {
      this.containerEl.addEventListener(type, (event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
      });
    }
  }

  /**
   * The drop zone: files dragged over it light it up, and import when let
   * go. The drop stops here, so Obsidian does not also copy the files into
   * the vault. Drags that carry no files (text, a vault file from the
   * explorer) are left alone.
   */
  private listenForDrops(zone: HTMLElement): void {
    let depth = 0;
    const highlight = (on: boolean): void => {
      zone.toggleClass("is-dragging", on);
    };
    zone.addEventListener("dragenter", (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth++;
      highlight(!this.busy);
    });
    zone.addEventListener("dragover", (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.dataTransfer) event.dataTransfer.dropEffect = this.busy ? "none" : "copy";
    });
    zone.addEventListener("dragleave", (event) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) highlight(false);
    });
    zone.addEventListener("drop", (event) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      depth = 0;
      highlight(false);
      if (this.busy || !this.active()) return;
      const files = Array.from(event.dataTransfer?.files ?? []);
      const accepted = this.selectedFiles(files, true);
      if (accepted.length > 0) {
        void this.run(
          accepted.map((file) => ({ name: file.name, read: () => file.arrayBuffer() })),
        );
      }
    });
  }

  private selectedFiles<T extends { name: string }>(
    files: readonly T[],
    reportRefused: boolean,
  ): T[] {
    if (!this.active()) return [];
    const selection = this.options.selectFiles(
      files.map((file) => ({ name: file.name, supported: isImportFileName(file.name) })),
    );
    if (!selection || !this.active()) return [];
    const { refused } = selection;
    const indices: unknown = selection.accepted;
    if (
      !Array.isArray(indices) ||
      typeof refused !== "string" ||
      new Set(indices).size !== indices.length ||
      (indices as unknown[]).some(
        (index) =>
          typeof index !== "number" ||
          !Number.isInteger(index) ||
          !files[index] ||
          !isImportFileName(files[index].name),
      )
    ) {
      new Notice("FolioWorks: the selected files are unavailable.");
      return [];
    }
    if (reportRefused && refused) new Notice(refused);
    return (indices as number[]).map((index) => files[index]);
  }

  override onClose(): void {
    this.closed = true;
    for (const picker of this.pickerDialogs) picker.close();
    this.pickerDialogs.clear();
    this.contentEl.empty();
    this.options.onClosed?.();
  }

  private active(): boolean {
    return !this.closed && this.options.current();
  }

  /** The dialog's title at each step, tagged as a beta. */
  private showTitle(text: string): void {
    this.titleEl.setText(text);
    this.titleEl.createSpan({ cls: "finenotes-x-beta-tag", text: "Beta" });
  }

  // --- Step 1: choose files ---------------------------------------------------

  /**
   * The first screen, in two columns: where the notebooks come from (drop
   * zone with the picker, or a vault file) and what comes over. Under them,
   * where they go (a folder button that opens the folder list) and the
   * export help. On a narrow screen the columns stack.
   */
  private showPicker(): void {
    if (!this.active()) return;
    this.titleEl.setText("Import notebooks");
    const el = this.contentEl;
    el.empty();
    const cols = el.createDiv({ cls: "finenotes-x-import-cols" });

    // Where from: the drop zone, with the picker inside it, and the vault.
    const from = cols.createDiv({ cls: "finenotes-x-import-from" });
    const zone = from.createDiv({ cls: "finenotes-x-import-drop" });
    setIcon(zone.createDiv({ cls: "finenotes-x-import-drop-icon" }), "file-up");
    zone.createDiv({
      cls: "finenotes-x-import-drop-title",
      text: Platform.isPhone ? "Choose notebooks" : "Drop files or a .zip",
    });
    zone.createDiv({
      cls: "finenotes-x-import-drop-desc",
      text: "Notebook files or a PDF, several at once",
    });
    const choose = zone.createEl("button", {
      cls: "mod-cta clickable-icon finenotes-x-import-drop-button",
      text: "Choose files",
      attr: { type: "button" },
    });
    choose.addEventListener("click", () => {
      if (!this.active()) return;
      // Opened inside the tap: iPadOS only shows a picker for a click made in a gesture.
      void pickFiles(el).then((files) => {
        const accepted = this.selectedFiles(files, false);
        if (accepted.length > 0)
          void this.run(
            accepted.map((file) => ({ name: file.name, read: () => file.arrayBuffer() })),
          );
      });
    });
    this.listenForDrops(zone);

    const vault = from.createEl("button", {
      cls: "finenotes-x-import-row clickable-icon",
      attr: { type: "button" },
    });
    setIcon(vault.createSpan({ cls: "finenotes-x-import-row-icon" }), "folder-open");
    vault.createSpan({ cls: "finenotes-x-import-row-label", text: "From this vault" });
    setIcon(vault.createSpan({ cls: "finenotes-x-import-row-icon is-trailing" }), "chevron-right");
    vault.addEventListener("click", () => {
      if (!this.active()) return;
      const picker = new VaultImportSuggestModal(
        this.app,
        () =>
          this.selectedFiles(
            this.app.vault.getFiles().filter((file) => isImportFileName(file.name)),
            false,
          ),
        (file) => {
          void this.run([{ name: file.name, read: () => this.app.vault.readBinary(file) }]);
        },
        () => this.pickerDialogs.delete(picker),
      );
      this.pickerDialogs.add(picker);
      picker.open();
    });

    // What comes over.
    const what = cols.createDiv({ cls: "finenotes-x-import-what" });
    what.createDiv({ cls: "finenotes-x-import-what-title", text: "What comes over" });
    for (const line of ["Handwriting, still editable", "Paper and templates", "Pictures"]) {
      const item = what.createDiv({ cls: "finenotes-x-import-what-item" });
      setIcon(item.createSpan({ cls: "finenotes-x-import-what-check" }), "check");
      item.createSpan({ text: line });
    }
    what.createDiv({
      cls: "finenotes-x-import-what-apps",
      text: "From Goodnotes, Freenotes, Notability and more.",
    });
    // A PDF's own content is never turned back into ink: say so before anyone picks one.
    const pdf = what.createDiv({ cls: "finenotes-x-import-what-note" });
    setIcon(pdf.createSpan({ cls: "finenotes-x-import-what-note-icon" }), "file-text");
    pdf.createSpan({
      text: "A PDF comes in as it is: you can write over its pages, but what's already on them can't be edited.",
    });

    // Where to, and help.
    const footer = el.createDiv({ cls: "finenotes-x-import-footer" });
    footer.createSpan({ cls: "finenotes-x-import-footer-label", text: "Save to" });
    const folder = footer.createEl("button", {
      cls: "finenotes-x-import-folder clickable-icon",
      attr: { type: "button", "aria-label": "Choose the folder to save to" },
    });
    setIcon(folder.createSpan({ cls: "finenotes-x-import-folder-icon" }), "folder");
    const folderName = folder.createSpan({ cls: "finenotes-x-import-folder-name" });
    setIcon(folder.createSpan({ cls: "finenotes-x-import-folder-icon" }), "chevron-down");
    const showFolder = (): void => {
      folderName.setText(this.folder || "Vault's top folder");
    };
    showFolder();
    folder.addEventListener("click", () => {
      if (!this.active()) return;
      const picker = new FolderSuggestModal(
        this.app,
        (path) => {
          if (!this.active()) return;
          this.folder = normalizeFolder(path);
          showFolder();
        },
        "Choose a folder for the imported notebooks",
        this.folder,
        () => this.pickerDialogs.delete(picker),
      );
      this.pickerDialogs.add(picker);
      picker.open();
    });

    const helpToggle = footer.createEl("button", {
      cls: "finenotes-x-import-help-toggle clickable-icon",
      text: "How do I export?",
      attr: { type: "button", "aria-expanded": "false" },
    });
    const help = el.createDiv({ cls: "finenotes-x-import-help is-hidden" });
    helpToggle.addEventListener("click", () => {
      const open = help.hasClass("is-hidden");
      help.toggleClass("is-hidden", !open);
      helpToggle.setAttribute("aria-expanded", String(open));
    });
    const steps = help.createEl("ul");
    steps.createEl("li", {
      text:
        "Goodnotes: in the library tap Select, pick notebooks or whole folders, tap Export and " +
        "choose the Goodnotes format. Several at once come as one .zip, folders and all. An " +
        "auto-backup .zip in Goodnotes format works too.",
    });
    steps.createEl("li", {
      text:
        "Notability: share or export a note in the Note format. For everything at once, turn " +
        "on Auto-backup with the Note format.",
    });
    steps.createEl("li", {
      text:
        "Xournal++ and Saber: the notebook file itself (.xopp, .xoj, .sbn2, .sba). reMarkable: " +
        "export a notebook as .rmdoc. Supernote: the .note file from the device. FreeNotes: " +
        "share a notebook as a .freenotes file.",
    });
    steps.createEl("li", {
      text:
        "Noteful: export a notebook in the Noteful format (.noteful), or make a backup and pick its " +
        "files. Any other app (Apple Notes, Noteshelf, Nebo, CollaNote…): export a PDF. A PDF " +
        "stays a PDF: you write over its pages, but its own handwriting and text can't be edited.",
    });
    steps.createEl("li", {
      text: "Save the file to this vault's folder or to Files, then choose it here.",
    });
  }
  // --- Step 2: convert and save ------------------------------------------------

  private async run(files: readonly Picked[]): Promise<void> {
    if (this.busy || !this.active()) return;
    this.busy = true;
    const el = this.contentEl;
    el.empty();
    this.showTitle("Importing…");
    const status = el.createEl("p");
    const batch: ImportBatch = { results: [], failures: [] };
    const written: Array<{ result: ImportResult; file: TFile }> = [];
    let presentation: {
      heading: string;
      descriptions: readonly string[];
      actions: NotebookImportResultActions;
    } | null = null;
    const pending: { pdfSave: Promise<void> | null } = { pdfSave: null };
    try {
      let running = true;
      const current = (): boolean => running && !this.closed && this.options.current();
      let nextFile = 0;
      let reading = false;
      try {
        await this.options.run({
          get current() {
            return current();
          },
          count: files.length,
          name: (index) => {
            const picked = files[index];
            if (!current() || !picked || index !== nextFile || reading || pending.pdfSave)
              throw new Error("The import file is unavailable.");
            return picked.name;
          },
          progress: (message) => {
            if (current()) status.setText(message);
          },
          read: async (index) => {
            if (!current()) return null;
            const picked = files[index];
            if (!picked || index !== nextFile || reading || pending.pdfSave)
              throw new Error("The import file is unavailable.");
            nextFile++;
            reading = true;
            let bytes: Uint8Array;
            try {
              bytes = new Uint8Array(await picked.read());
            } finally {
              reading = false;
            }
            if (!current()) return null;
            let converted: ImportBatch | null = null;
            let phase: "ready" | "converting" | "converted" | "done" = "ready";
            let nextResult = 0;
            const pdf = isPdf(bytes);
            return {
              pdf,
              convertPdf: async () => {
                if (!current() || !pdf || phase !== "ready")
                  throw new Error("The import file is unavailable.");
                phase = "converting";
                converted = await importPdf(bytes, picked.name);
                phase = "converted";
                batch.failures.push(...converted.failures);
                return converted.results.length;
              },
              savePdf: async (resultIndex) => {
                if (!current()) return;
                const result = converted?.results[resultIndex];
                if (
                  phase !== "converted" ||
                  !result ||
                  resultIndex !== nextResult ||
                  pending.pdfSave
                )
                  throw new Error("The imported notebook is unavailable.");
                nextResult++;
                const saving = async (): Promise<void> => {
                  try {
                    written.push({ result, file: await this.save(result) });
                    batch.results.push(result);
                  } catch (error) {
                    batch.failures.push({
                      name: result.title,
                      reason: `It could not be saved (${errorMessage(error)}).`,
                    });
                  }
                };
                pending.pdfSave = saving();
                try {
                  await pending.pdfSave;
                } finally {
                  pending.pdfSave = null;
                }
              },
              convertNotebook: async (selectSingle, selectArchive, visitBackup, save) => {
                if (!current() || pdf || phase !== "ready")
                  throw new Error("The import file is unavailable.");
                phase = "converting";
                const one = await importNotebooks(bytes, picked.name, {
                  selectSingle,
                  selectArchive,
                  visitBackup,
                  measurePdf: (pdf) => measurePdfPages(ownBuffer(pdf)),
                  rasterizePdf: (pdf) => rasterizePdfFirstPage(pdf),
                  onResult: async (result) => {
                    let saved = false;
                    let open = true;
                    let dispatchFailed = false;
                    let dispatchError: unknown;
                    const state: { pending: Promise<void> | null } = { pending: null };
                    try {
                      await save({
                        save: () => {
                          if (!current()) return Promise.resolve();
                          if (saved || !open) {
                            const rejected = Promise.reject(
                              new Error("The imported notebook is unavailable."),
                            );
                            void rejected.catch(() => {});
                            return rejected;
                          }
                          saved = true;
                          const pending = this.save(result).then((file) => {
                            written.push({ result, file });
                          });
                          // Keep a detached plugin call from becoming an unhandled rejection.
                          void pending.catch(() => {});
                          state.pending = pending;
                          return pending;
                        },
                      });
                    } catch (error) {
                      dispatchFailed = true;
                      dispatchError = error;
                    } finally {
                      open = false;
                    }
                    if (state.pending) await state.pending;
                    if (dispatchFailed) {
                      if (!saved) throw dispatchError;
                      batch.failures.push({
                        name: result.title,
                        reason: `The import handler failed after saving (${errorMessage(dispatchError)}).`,
                      });
                    }
                    if (current() && !saved)
                      throw new Error("The imported notebook was not saved.");
                  },
                  cancelled: () => !current(),
                });
                phase = "done";
                batch.failures.push(...one.failures);
                batch.results.push(...one.results);
              },
            };
          },
          failure: (index, error) => {
            const picked = files[index];
            if (picked)
              batch.failures.push({
                name: picked.name,
                reason: `It could not be read (${errorMessage(error)}).`,
              });
          },
          summary: () => {
            if (!current() || pending.pdfSave) throw new Error("The import is unavailable.");
            return {
              resultCount: batch.results.length,
              notebooks: written.map(({ result }) => ({
                source: result.source,
                app: result.app,
                pages: result.doc.pages.length,
                pictures: result.doc.pages.reduce((count, page) => count + page.images.length, 0),
              })),
            };
          },
          present: (heading, descriptions, actions) => {
            const values: unknown = descriptions;
            if (
              !current() ||
              pending.pdfSave ||
              presentation ||
              typeof heading !== "string" ||
              !Array.isArray(values) ||
              values.length !== written.length ||
              !actions ||
              typeof actions.open !== "function" ||
              typeof actions.more !== "function"
            )
              throw new Error("The import results are unavailable.");
            const safeDescriptions = (values as unknown[]).map((description) => {
              if (typeof description !== "string")
                throw new Error("The import results are unavailable.");
              return description;
            });
            presentation = { heading, descriptions: safeDescriptions, actions };
          },
        });
      } finally {
        running = false;
        // A save that already created attachments must finish before reporting cancellation.
        if (pending.pdfSave) await pending.pdfSave;
      }
    } finally {
      this.busy = false;
    }
    if (this.closed || !this.options.current()) {
      // Closed mid-import: what was saved stays, and the user is told so.
      if (written.length > 0) {
        new Notice(
          `Import stopped. ${written.length} notebook${written.length === 1 ? " was" : "s were"} imported.`,
        );
      }
      return;
    }
    if (presentation) this.showResults(batch, written, presentation);
    else {
      this.showTitle("Import stopped");
      el.empty();
      el.createEl("p", {
        text: `The import could not finish. ${written.length} notebook${written.length === 1 ? " was" : "s were"} saved.`,
      });
    }
  }

  /** A queued save can cancel safely until it starts staging attachments. */
  private save(result: ImportResult): Promise<TFile> {
    const dir = normalizeFolder(this.folder);
    return withNotebookOutput(this.app.vault, () => {
      if (this.closed || !this.options.current())
        throw new DOMException("Import cancelled", "AbortError");
      return this.writeNotebook(result, dir);
    });
  }

  /** Write one converted notebook and its attachments; returns the notebook file. */
  private async writeNotebook(result: ImportResult, dir: string): Promise<TFile> {
    const vault = this.app.vault;
    const parent = dir ? vault.getFolderByPath(dir) : vault.getRoot();
    const taken = new Set(parent?.children.map((child) => child.name) ?? []);
    const paths = notebookPaths(dir, result.title, "notebook", this.options.ownFolder, taken);
    for (const path of paths.folders) {
      if (!vault.getFolderByPath(path)) await vault.createFolder(path);
    }
    const notePath = normalizePath(joinVaultPath(paths.folder, paths.fileName));
    if (paths.attachments) result.doc.folders = { ...paths.attachments };

    const created: { file: TFile; path: string }[] = [];
    try {
      const saved = new Map<string, string>();
      for (const attachment of result.attachments) {
        const dot = attachment.name.lastIndexOf(".");
        const ext = dot > 0 ? attachment.name.slice(dot + 1) : "bin";
        const bytes = ownBuffer(attachment.bytes);
        const file = await saveImageAttachment(
          this.app,
          { bytes, mime: attachment.mime, ext, width: 0, height: 0 },
          attachment.name,
          notePath,
          paths.attachments?.images,
        );
        created.push({ file, path: file.path });
        saved.set(attachment.name, file.path);
      }
      relinkAttachments(result.doc, saved);

      const heading = cleanTitle(result.title) || stripInkSuffix(paths.fileName);
      const body = withPageText(
        newNoteBody(heading, new Date().toISOString()),
        result.doc,
        result.pageText,
      );
      const content = buildInkFile(body, result.doc);
      return await vault.create(notePath, content);
    } catch (error) {
      const cleanupErrors: string[] = [];
      for (const { file, path } of created.reverse()) {
        if (file.path !== path || vault.getFileByPath(path) !== file) continue;
        try {
          await this.app.fileManager.trashFile(file);
        } catch (cleanupError) {
          cleanupErrors.push(errorMessage(cleanupError));
        }
      }
      if (cleanupErrors.length > 0) {
        throw new Error(
          `${errorMessage(error)} Cleanup also failed (${cleanupErrors.join("; ")}).`,
        );
      }
      throw error;
    }
  }

  // --- Step 3: what came over ----------------------------------------------------

  private showResults(
    batch: ImportBatch,
    written: Array<{ result: ImportResult; file: TFile }>,
    presentation: {
      heading: string;
      descriptions: readonly string[];
      actions: NotebookImportResultActions;
    },
  ): void {
    this.showTitle(presentation.heading);
    const el = this.contentEl;
    el.empty();

    for (const [index, { result, file }] of written.entries()) {
      const row = new Setting(el).setName(result.title).setDesc(presentation.descriptions[index]);
      setIcon(row.nameEl.createSpan({ cls: "finenotes-x-import-mark", prepend: true }), "check");
      for (const warning of result.warnings) {
        row.descEl.createDiv({ text: warning, cls: "mod-warning" });
      }
      row.addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText("Open")
          .onClick(() => this.openResult(file, presentation.actions)),
      );
    }
    for (const failure of batch.failures) {
      const row = new Setting(el).setName(failure.name).setDesc(failure.reason);
      row.descEl.addClass("mod-warning");
      setIcon(
        row.nameEl.createSpan({ cls: "finenotes-x-import-mark", prepend: true }),
        "alert-triangle",
      );
    }

    const buttons = new Setting(el);
    const first = written[0];
    if (first) {
      buttons.addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText(written.length === 1 ? "Open notebook" : "Open the first")
          .setCta()
          .onClick(() => this.openResult(first.file, presentation.actions)),
      );
    }
    buttons
      .addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText("Import more")
          .onClick(() => this.moreResults(presentation.actions)),
      )
      .addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText("Done")
          .onClick(() => this.close()),
      );
  }

  private openResult(file: TFile, actions: NotebookImportResultActions): void {
    if (!this.active()) return;
    let running = true;
    let closed = false;
    let opened = false;
    const current = (): boolean => running && this.options.current() && (!this.closed || closed);
    try {
      actions.open({
        get current() {
          return current();
        },
        close: () => {
          if (!current() || closed) return;
          closed = true;
          this.close();
        },
        open: () => {
          if (!current() || !closed || opened) return;
          opened = true;
          void this.options.open(file);
        },
      });
    } catch (error) {
      if (this.options.current())
        new Notice(
          `FolioWorks: couldn't open the imported notebook — ${errorMessage(error)}`,
          8000,
        );
    } finally {
      running = false;
    }
  }

  private moreResults(actions: NotebookImportResultActions): void {
    if (!this.active()) return;
    let running = true;
    const current = (): boolean => running && this.active();
    try {
      actions.more({
        get current() {
          return current();
        },
        showPicker: () => {
          if (current()) this.showPicker();
        },
      });
    } catch (error) {
      if (this.options.current())
        new Notice(`FolioWorks: couldn't reopen import — ${errorMessage(error)}`, 8000);
    } finally {
      running = false;
    }
  }
}

/** The bytes as an ArrayBuffer of their own, copied only when they share one. */
function ownBuffer(bytes: Uint8Array): ArrayBuffer {
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength;
  return whole && bytes.buffer instanceof ArrayBuffer ? bytes.buffer : bytes.slice().buffer;
}

/** Notebook files already in the vault. */
class VaultImportSuggestModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly items: () => TFile[],
    private readonly pick: (file: TFile) => void,
    private readonly onPickerClosed: () => void,
  ) {
    super(app);
    this.setPlaceholder("Find a .goodnotes, .note or .zip file in the vault…");
  }
  getItems(): TFile[] {
    return this.items();
  }
  getItemText(file: TFile): string {
    return file.path;
  }
  onChooseItem(file: TFile): void {
    this.pick(file);
  }
  override onClose(): void {
    super.onClose();
    this.onPickerClosed();
  }
}

/**
 * The system picker, several files at once. On iPad and phones no `accept`
 * is set: iOS greys out file types it has no app registered for, which would
 * hide a `.goodnotes` file once Goodnotes is uninstalled. Picks with other
 * extensions are dropped.
 */
function pickFiles(host: HTMLElement): Promise<File[]> {
  const input = host.createEl("input", {
    cls: "finenotes-x-file-input",
    attr: { type: "file", multiple: "", "aria-hidden": "true", tabindex: "-1" },
  });
  if (!Platform.isMobile) input.accept = IMPORT_EXTENSIONS.map((ext) => `.${ext}`).join(",");
  return new Promise((resolve) => {
    let settled = false;
    const finish = (files: File[]): void => {
      if (settled) return;
      settled = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener("change", () => finish(Array.from(input.files ?? [])));
    input.addEventListener("cancel", () => finish([]));
    input.click();
  });
}

/** A PDF from another app: its pages as paper, its ink annotations as ink. */
async function importPdf(bytes: Uint8Array, name: string): Promise<ImportBatch> {
  const leaf = name.split(/[\\/]/).pop() ?? name;
  const title = leaf.replace(/\.pdf$/i, "") || "Imported notebook";
  const { pages, madeBy } = await readPdfPages(bytes);
  return { results: [readPdf(bytes, pages, title, madeBy)], failures: [] };
}

/**
 * Open the import dialog. `openImportNotebook(folder)` in the plugin calls
 * this with its own settings.
 */
export function openImportNotebookModal(
  app: App,
  options: ImportNotebookOptions,
): ImportNotebookModal {
  const modal = new ImportNotebookModal(app, options);
  modal.open();
  return modal;
}
