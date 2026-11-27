import type { Disposable, ViewContext } from "./types";
import type { ExportScope, PdfSelection, RangeResult } from "./export-selection";

export interface PdfExportSummaryInput {
  readonly scope: ExportScope;
  readonly pages: readonly number[];
  readonly rangeError: string | null;
  readonly fileName: string;
  readonly folder: string | null;
  readonly noun: string;
}

export interface PdfExportSummary {
  readonly text: string;
  readonly error: boolean;
  readonly canExport: boolean;
}

/** One export with host-owned pages, rendering and storage. */
export interface PdfExportJob {
  readonly current: boolean;
  readonly hasPdfBackdrop: boolean;
  stream(): Promise<void>;
  compose(): Promise<void>;
}

/** A dialog run with host-owned controls and output. */
export interface PdfExportDialogJob {
  readonly current: boolean;
  begin(): boolean;
  render(): Promise<void>;
  success(): void;
  failure(error: unknown): void;
}

/** A share sheet must be opened synchronously from the user's gesture. */
export interface PdfExportShareJob {
  readonly current: boolean;
  share(): void;
}

/** Open only the file produced by this dialog after closing it. */
export interface PdfExportOpenJob {
  readonly current: boolean;
  close(): void;
  open(): void;
}

export interface PdfExportHandler {
  share(job: PdfExportShareJob): void;
  open(job: PdfExportOpenJob): void;
  dialog(job: PdfExportDialogJob): Promise<void>;
  run(job: PdfExportJob): Promise<void>;
  progress(done: number, total: number): string;
  format(pages: readonly number[]): string;
  summary(input: PdfExportSummaryInput): PdfExportSummary;
  pages(selection: PdfSelection): number[];
  parse(input: string, total: number): RangeResult;
  toggle(selection: PdfSelection, index: number, anchor: number | null, extend: boolean): number[];
}

export interface NotebookExportService {
  registerPdf(view: ViewContext, handler: PdfExportHandler): Disposable;
}
