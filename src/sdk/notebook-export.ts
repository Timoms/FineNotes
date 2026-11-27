import type { Disposable, ViewContext } from "./types";

/** One export with host-owned pages, rendering and storage. */
export interface PdfExportJob {
  readonly current: boolean;
  readonly hasPdfBackdrop: boolean;
  stream(): Promise<void>;
  compose(): Promise<void>;
}

export interface NotebookExportService {
  registerPdf(view: ViewContext, run: (job: PdfExportJob) => Promise<void>): Disposable;
}
