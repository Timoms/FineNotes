import type {
  ArchiveNotebookFormat,
  NotebookImportBackup,
  NotebookImportJob,
  PdfImportReadJob,
  PluginDefinition,
  SingleNotebookFormat,
} from "../../sdk";

const SINGLE_FORMATS: readonly SingleNotebookFormat[] = [
  "noteful",
  "xournal",
  "supernote",
  "remarkable",
  "saber",
];

const ARCHIVE_FORMATS: readonly ArchiveNotebookFormat[] = [
  "template",
  "goodnotes",
  "freenotes",
  "saber",
  "remarkable",
  "notability",
];

export async function visitBackup(backup: NotebookImportBackup): Promise<void> {
  for (let index = 0; index < backup.packedCount && backup.current; index++) {
    await backup.importPacked(index);
  }
  for (let index = 0; index < backup.folderCount && backup.current; index++) {
    await backup.importFolder(index);
  }
}

export async function runNotebookImport(job: NotebookImportJob): Promise<void> {
  for (let index = 0; index < job.count && job.current; index++) {
    try {
      const file = await job.read(index);
      if (!job.current || !file) continue;
      if (file.pdf) {
        const count = await file.convertPdf();
        for (let page = 0; page < count && job.current; page++) {
          await file.savePdf(page);
        }
      } else {
        await file.convertNotebook(
          (matches) => SINGLE_FORMATS.find(matches) ?? null,
          (matches) => ARCHIVE_FORMATS.find(matches) ?? null,
          visitBackup,
          async (result) => {
            if (job.current) await result.save();
          },
        );
      }
    } catch (error) {
      job.failure(index, error);
    }
  }
}

export async function preparePdfImport(job: PdfImportReadJob): Promise<void> {
  try {
    if (!job.current) return;
    await job.read();
    if (!job.current) return;
    await job.measure();
    if (job.current) job.choose();
  } catch (error) {
    if (job.current) job.failure(error);
  } finally {
    job.finish();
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
        const service = context.service("notebookImport");
        service.register(runNotebookImport);
        context.onView((view) => {
          service.registerPdf(view, preparePdfImport);
        });
      },
    }),
  };
}
