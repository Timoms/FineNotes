import type { Disposable, NotebookImportJob, NotebookImportService } from "../sdk";
import type { PluginSession } from "./host";

export function notebookImportProvider(
  register: (current: () => boolean, run: (job: NotebookImportJob) => Promise<void>) => Disposable,
): (session: PluginSession) => NotebookImportService {
  return (session) => ({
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
