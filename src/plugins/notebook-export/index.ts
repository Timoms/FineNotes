import {
  allExportPages,
  formatExportRange,
  parsePageRange,
  toggleExportSelection,
  type PdfExportDialogJob,
  type PdfExportHandler,
  type PdfExportJob,
  type PdfExportSummary,
  type PdfExportSummaryInput,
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

export function exportSummary(input: PdfExportSummaryInput): PdfExportSummary {
  if (input.rangeError !== null) return { text: input.rangeError, error: true, canExport: false };
  const count = input.pages.length;
  if (count === 0) return { text: "Tap the pages to export.", error: false, canExport: false };
  const reordered = input.pages.some((page, index) => index > 0 && page < input.pages[index - 1]);
  const which =
    input.scope !== "custom"
      ? ""
      : ` (${formatExportRange(input.pages)}${reordered ? ", in that order" : ""})`;
  const location = input.folder !== null ? `in “${input.folder}”.` : `next to this ${input.noun}.`;
  return {
    text: `${count === 1 ? "1 page" : `${count} pages`}${which}, saved as “${input.fileName}” ${location}`,
    error: false,
    canExport: true,
  };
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
  format: formatExportRange,
  summary: exportSummary,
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
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Export preferences are unavailable");
        return [
          {
            kind: "text",
            id: "folder",
            label: "Folder for PDF exports",
            hint: "For notebooks without their own folder. Leave empty to save next to the notebook.",
            read: () => preferences.get("exportsFolder"),
            change: (value) =>
              preferences.set(
                "exportsFolder",
                value
                  .trim()
                  .replace(/\\/g, "/")
                  .replace(/^\/+|\/+$/g, ""),
              ),
          },
        ];
      },
    },
    manifest: {
      id: "notebook-export",
      name: "Notebook export",
      category: "Notebook",
      icon: "file-output",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["notebookExport", "preferences"],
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
