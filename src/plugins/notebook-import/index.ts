import type { NotebookImportJob, PluginDefinition } from "../../sdk";

export async function runNotebookImport(job: NotebookImportJob): Promise<void> {
  for (let index = 0; index < job.count && job.current; index++) {
    await job.process(index);
  }
}

export function notebookImportPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "notebook-import",
      name: "Notebook import",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["notebookImport"],
    },
    create: () => ({
      activate(context) {
        context.service("notebookImport").register(runNotebookImport);
      },
    }),
  };
}
