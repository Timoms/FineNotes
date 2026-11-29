import type { Disposable, ViewContext } from "./types";

/** Single-file formats, identified by host-owned byte inspection. */
export type SingleNotebookFormat = "noteful" | "xournal" | "supernote" | "remarkable" | "saber";
export type SelectSingleNotebookFormat = (
  matches: (format: SingleNotebookFormat) => boolean,
) => SingleNotebookFormat | null;

/** Archive formats, identified by host-owned entry inspection. */
export type ArchiveNotebookFormat =
  "template" | "goodnotes" | "freenotes" | "saber" | "remarkable" | "notability";
/** Inspect an archive's format matches synchronously. Null leaves the host to check for a backup. */
export type SelectArchiveNotebookFormat = (
  matches: (format: ArchiveNotebookFormat) => boolean,
) => ArchiveNotebookFormat | null;

/** A backup exposes ordered work without exposing archive bytes or paths. */
export interface NotebookImportBackup {
  readonly current: boolean;
  readonly packedCount: number;
  readonly folderCount: number;
  importPacked(index: number): Promise<void>;
  importFolder(index: number): Promise<void>;
}

/** One converted notebook, with host-owned content and storage. */
export interface NotebookImportResult {
  save(): Promise<void>;
}

/** One picked file, held by the host while its workflow runs. */
export interface NotebookImportFile {
  readonly pdf: boolean;
  convertPdf(): Promise<number>;
  savePdf(index: number): Promise<void>;
  convertNotebook(
    select: SelectSingleNotebookFormat,
    selectArchive: SelectArchiveNotebookFormat,
    visitBackup: (backup: NotebookImportBackup) => Promise<void>,
    save: (result: NotebookImportResult) => Promise<void>,
  ): Promise<void>;
}

/** Presentation data without document content or attachment paths. */
export interface NotebookImportSummary {
  readonly resultCount: number;
  readonly notebooks: readonly {
    readonly source: string;
    readonly app?: string;
    readonly pages: number;
    readonly pictures: number;
  }[];
}

/** A result action can only open its selected, host-held notebook. */
export interface NotebookImportOpenAction {
  readonly current: boolean;
  close(): void;
  open(): void;
}

export interface NotebookImportResultActions {
  open(action: NotebookImportOpenAction): void;
  more(action: { readonly current: boolean; showPicker(): void }): void;
}

export interface NotebookImportCandidate {
  readonly name: string;
  readonly supported: boolean;
}

export interface NotebookImportFileSelection {
  readonly accepted: readonly number[];
  readonly refused: string;
}

/** A single import dialog's ordered, cancellable batch. */
export interface NotebookImportJob {
  readonly current: boolean;
  readonly count: number;
  name(index: number): string;
  progress(message: string): void;
  read(index: number): Promise<NotebookImportFile | null>;
  failure(index: number, error: unknown): void;
  summary(): NotebookImportSummary;
  present(
    heading: string,
    descriptions: readonly string[],
    actions: NotebookImportResultActions,
  ): void;
}

/** Host-held PDF data scoped to one notebook view. */
export interface PdfImportReadJob {
  readonly current: boolean;
  read(): Promise<void>;
  measure(): Promise<void>;
  choose(): void;
  failure(error: unknown): void;
  finish(): void;
}

/** One dialog's selected-page insertion, with host-owned document mutation. */
export interface PdfImportInsertJob {
  readonly current: boolean;
  readonly all: boolean;
  readonly range: string;
  readonly total: number;
  invalid(message: string): void;
  begin(): boolean;
  insert(indices: readonly number[]): Promise<boolean>;
  success(): void;
  refused(): void;
  failure(error: unknown): void;
  finish(): void;
}

export interface PdfImportHandler {
  prepare(job: PdfImportReadJob): Promise<void>;
  insert(job: PdfImportInsertJob): Promise<void>;
}

export interface NotebookImportService {
  registerPdf(view: ViewContext, handler: PdfImportHandler): Disposable;
  register(
    run: (job: NotebookImportJob) => Promise<void>,
    selectFiles: (files: readonly NotebookImportCandidate[]) => NotebookImportFileSelection,
  ): Disposable;
}
