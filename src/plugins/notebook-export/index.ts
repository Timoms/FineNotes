import type { PdfExportJob, PluginDefinition } from "../../sdk";

export async function exportPdf(job: PdfExportJob): Promise<void> {
  if (!job.current) return;
  if (job.hasPdfBackdrop) await job.compose();
  else await job.stream();
}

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
          service.registerPdf(view, exportPdf);
        });
      },
    }),
  };
}
