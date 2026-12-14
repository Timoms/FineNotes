import { allExportPages, parsePageRange } from "../../sdk";
import type {
  ArchiveNotebookFormat,
  NotebookImportBackup,
  NotebookImportCandidate,
  NotebookImportFileSelection,
  NotebookImportJob,
  NotebookImportSummary,
  NotebookImportResultActions,
  PdfImportReadJob,
  PdfImportInsertJob,
  PluginDefinition,
  SelectArchiveNotebookFormat,
  SelectSingleNotebookFormat,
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

export const selectSingleFormat: SelectSingleNotebookFormat = (matches) =>
  SINGLE_FORMATS.find(matches) ?? null;

export const selectArchiveFormat: SelectArchiveNotebookFormat = (matches) =>
  ARCHIVE_FORMATS.find(matches) ?? null;

const SOURCE_NAMES: Readonly<Record<string, string>> = {
  goodnotes: "Goodnotes",
  notability: "Notability",
  noteful: "Noteful",
  xournal: "Xournal++",
  saber: "Saber",
  remarkable: "reMarkable",
  supernote: "Supernote",
  freenotes: "FreeNotes",
  template: "FolioWorks template",
  pdf: "a PDF",
};

export function importPresentation(summary: NotebookImportSummary): {
  heading: string;
  descriptions: string[];
} {
  const count = summary.resultCount;
  const heading =
    count === 0 ? "Nothing was imported" : `Imported ${count} notebook${count === 1 ? "" : "s"}`;
  const descriptions = summary.notebooks.map(({ source, app, pages, pictures }) => {
    const parts = [`${pages} page${pages === 1 ? "" : "s"}`, `from ${app ?? SOURCE_NAMES[source]}`];
    if (pictures > 0) parts.push(`${pictures} picture${pictures === 1 ? "" : "s"}`);
    return parts.join(" · ");
  });
  return { heading, descriptions };
}

export async function visitBackup(backup: NotebookImportBackup): Promise<void> {
  for (let index = 0; index < backup.packedCount && backup.current; index++) {
    await backup.importPacked(index);
  }
  for (let index = 0; index < backup.folderCount && backup.current; index++) {
    await backup.importFolder(index);
  }
}

/** The current file is named before reading so slow imports show immediate progress. */
export function importProgress(index: number, total: number, name: string): string {
  const leaf = name.split(/[\\/]/).pop() ?? name;
  return total > 1 ? `Importing ${index + 1} of ${total}: ${leaf}…` : `Importing ${leaf}…`;
}

export function selectFiles(
  files: readonly NotebookImportCandidate[],
): NotebookImportFileSelection {
  const accepted: number[] = [];
  const others: string[] = [];
  files.forEach((file, index) => {
    if (file.supported) accepted.push(index);
    else others.push(file.name);
  });
  if (others.length === 0) return { accepted, refused: "" };
  const named =
    others.slice(0, 2).join(", ") + (others.length > 2 ? ` and ${others.length - 2} more` : "");
  const one = others.length === 1;
  return {
    accepted,
    refused: `${named} ${one ? "is not a notebook" : "are not notebooks"} FolioWorks can import, so ${one ? "it was" : "they were"} left out.`,
  };
}

const RESULT_ACTIONS: NotebookImportResultActions = {
  open(action) {
    if (!action.current) return;
    action.close();
    if (action.current) action.open();
  },
  more(action) {
    if (action.current) action.showPicker();
  },
};

export async function runNotebookImport(job: NotebookImportJob): Promise<void> {
  for (let index = 0; index < job.count && job.current; index++) {
    try {
      job.progress(importProgress(index, job.count, job.name(index)));
      const file = await job.read(index);
      if (!job.current || !file) continue;
      if (file.pdf) {
        const count = await file.convertPdf();
        for (let page = 0; page < count && job.current; page++) {
          await file.savePdf(page);
        }
      } else {
        await file.convertNotebook(
          selectSingleFormat,
          selectArchiveFormat,
          visitBackup,
          async (result) => {
            if (job.current) await result.save();
          },
        );
      }
    } catch (error) {
      if (job.current) job.failure(index, error);
    }
  }
  if (job.current) {
    const { heading, descriptions } = importPresentation(job.summary());
    job.present(heading, descriptions, RESULT_ACTIONS);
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

export async function insertPdfPages(job: PdfImportInsertJob): Promise<void> {
  if (!job.current) return;
  const result = job.all
    ? { ok: true as const, pages: allExportPages(job.total) }
    : parsePageRange(job.range, job.total);
  if (!result.ok) {
    job.invalid(result.error);
    return;
  }
  if (!job.begin()) return;
  try {
    const inserted = await job.insert(result.pages);
    if (job.current) {
      if (inserted) job.success();
      else job.refused();
    }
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
      category: "Notebook",
      icon: "file-input",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["notebookImport"],
    },
    create: () => ({
      activate(context) {
        const service = context.service("notebookImport");
        service.register(runNotebookImport, selectFiles);
        context.onView((view) => {
          service.registerPdf(view, { prepare: preparePdfImport, insert: insertPdfPages });
        });
      },
    }),
  };
}
