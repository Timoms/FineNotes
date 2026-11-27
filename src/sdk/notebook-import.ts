import type { Disposable } from "./types";

/** One converted notebook, with host-owned content and storage. */
export interface NotebookImportResult {
  save(): Promise<void>;
}

/** One picked file, held by the host while its workflow runs. */
export interface NotebookImportFile {
  readonly pdf: boolean;
  convertPdf(): Promise<number>;
  savePdf(index: number): Promise<void>;
  convertNotebook(save: (result: NotebookImportResult) => Promise<void>): Promise<void>;
}

/** A single import dialog's ordered, cancellable batch. */
export interface NotebookImportJob {
  readonly current: boolean;
  readonly count: number;
  read(index: number): Promise<NotebookImportFile | null>;
  failure(index: number, error: unknown): void;
}

export interface NotebookImportService {
  register(run: (job: NotebookImportJob) => Promise<void>): Disposable;
}
