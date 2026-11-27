import type {
  Disposable,
  NotebookImportJob,
  NotebookImportService,
  PdfImportReadJob,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export function notebookImportProvider(
  register: (current: () => boolean, run: (job: NotebookImportJob) => Promise<void>) => Disposable,
  registerPdf: (
    view: ViewHandle,
    current: () => boolean,
    run: (job: PdfImportReadJob) => Promise<void>,
  ) => Disposable,
): (session: PluginSession) => NotebookImportService {
  return (session) => ({
    registerPdf(view, run) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const guarded = session.guard(run);
      return view.resources.add(
        registerPdf(
          view.id,
          () => session.isCurrent(view),
          async (job) => {
            if (session.isCurrent(view)) await guarded(job);
          },
        ),
      );
    },
    register(run) {
      const guarded = session.guard(run);
      return session.contribute(() =>
        register(
          () => !session.resources.signal.aborted,
          async (job) => {
            await guarded(job);
          },
        ),
      );
    },
  });
}
