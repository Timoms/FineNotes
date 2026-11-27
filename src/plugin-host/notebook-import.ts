import type {
  Disposable,
  NotebookImportJob,
  NotebookImportCandidate,
  NotebookImportDropSelection,
  NotebookImportService,
  PdfImportHandler,
  PdfImportInsertJob,
  PdfImportReadJob,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export function notebookImportProvider(
  register: (
    current: () => boolean,
    run: (job: NotebookImportJob) => Promise<void>,
    selectDropped: (
      files: readonly NotebookImportCandidate[],
    ) => NotebookImportDropSelection | undefined,
  ) => Disposable,
  registerPdf: (view: ViewHandle, current: () => boolean, handler: PdfImportHandler) => Disposable,
): (session: PluginSession) => NotebookImportService {
  return (session) => ({
    registerPdf(view, handler) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const prepare = session.guard((job: PdfImportReadJob) => handler.prepare(job));
      const insert = session.guard((job: PdfImportInsertJob) => handler.insert(job));
      return view.resources.add(
        registerPdf(view.id, () => session.isCurrent(view), {
          prepare: async (job) => {
            if (session.isCurrent(view)) await prepare(job);
          },
          insert: async (job) => {
            if (session.isCurrent(view)) await insert(job);
          },
        }),
      );
    },
    register(run, selectDropped) {
      const guarded = session.guard(run);
      const select = session.guard(selectDropped);
      return session.contribute(() =>
        register(
          () => !session.resources.signal.aborted,
          async (job) => {
            await guarded(job);
          },
          select,
        ),
      );
    },
  });
}
