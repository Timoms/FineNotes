import type { Disposable } from "./types";

/** A single import dialog's ordered, cancellable batch. */
export interface NotebookImportJob {
  readonly current: boolean;
  readonly count: number;
  process(index: number): Promise<void>;
}

export interface NotebookImportService {
  register(run: (job: NotebookImportJob) => Promise<void>): Disposable;
}
