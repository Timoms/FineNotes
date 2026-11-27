import {
  allExportPages,
  parsePageRange,
  toggleExportSelection,
  type PdfExportDialogJob,
  type PdfExportHandler,
  type PdfExportJob,
  type PluginDefinition,
} from "../../sdk";

export async function exportPdf(job: PdfExportJob): Promise<void> {
  if (!job.current) return;
  if (job.hasPdfBackdrop) await job.compose();
  else await job.stream();
}

export async function exportDialog(job: PdfExportDialogJob): Promise<void> {
  if (!job.current || !job.begin()) return;
  try {
    await job.render();
    if (job.current) job.success();
  } catch (error) {
    if (job.current && !(error instanceof DOMException && error.name === "AbortError"))
      job.failure(error);
  }
}

export const pdfExportHandler: PdfExportHandler = {
  dialog: exportDialog,
  open: (job) => {
    if (!job.current) return;
    job.close();
    if (job.current) job.open();
  },
  share: (job) => {
    if (job.current) job.share();
  },
  run: exportPdf,
  progress: (done, total) => (done < total ? `Rendering page ${done + 1} of ${total}…` : "Saving…"),
  parse: parsePageRange,
  pages: (selection) =>
    selection.scope === "all"
      ? allExportPages(selection.total)
      : selection.scope === "current"
        ? [selection.current]
        : [...selection.chosen],
  toggle: (selection, index, anchor, extend) =>
    toggleExportSelection(
      selection.scope === "all" ? allExportPages(selection.total) : selection.chosen,
      index,
      anchor,
      extend,
    ),
};

export function notebookExportPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "notebook-export",
      name: "Notebook export",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["notebookExport"],
    },
    create: () => ({
      activate(context) {
        const service = context.service("notebookExport");
        context.onView((view) => {
          service.registerPdf(view, pdfExportHandler);
        });
      },
    }),
  };
}
