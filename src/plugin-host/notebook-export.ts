import type { Disposable, NotebookExportService, PdfExportJob, ViewHandle } from "../sdk";
import type { PluginSession } from "./host";

export function notebookExportProvider(
  register: (
    view: ViewHandle,
    current: () => boolean,
    run: (job: PdfExportJob) => Promise<void>,
  ) => Disposable,
): (session: PluginSession) => NotebookExportService {
  return (session) => ({
    registerPdf(view, run) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const guarded = session.guard(run);
      return view.resources.add(
        register(
          view.id,
          () => session.isCurrent(view),
          async (job) => {
            await guarded(job);
          },
        ),
      );
    },
  });
}
