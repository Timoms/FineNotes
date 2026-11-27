import type { Disposable, ViewContext } from "./types";
import type { PdfSelection, RangeResult } from "./export-selection";

/** One export with host-owned pages, rendering and storage. */
export interface PdfExportJob {
  readonly current: boolean;
  readonly hasPdfBackdrop: boolean;
  stream(): Promise<void>;
  compose(): Promise<void>;
}

export interface PdfExportHandler {
  run(job: PdfExportJob): Promise<void>;
  pages(selection: PdfSelection): number[];
  parse(input: string, total: number): RangeResult;
  toggle(selection: PdfSelection, index: number, anchor: number | null, extend: boolean): number[];
}

export interface NotebookExportService {
  registerPdf(view: ViewContext, handler: PdfExportHandler): Disposable;
}
