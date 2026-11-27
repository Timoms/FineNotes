import type {
  Disposable,
  NotebookExportService,
  PdfExportDialogJob,
  PdfExportHandler,
  PdfExportJob,
  PdfExportOpenJob,
  PdfExportShareJob,
  PdfExportSummaryInput,
  PdfSelection,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export function notebookExportProvider(
  register: (view: ViewHandle, current: () => boolean, handler: PdfExportHandler) => Disposable,
): (session: PluginSession) => NotebookExportService {
  return (session) => ({
    registerPdf(view, handler) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const share = session.guard((job: PdfExportShareJob) => handler.share(job));
      const open = session.guard((job: PdfExportOpenJob) => handler.open(job));
      const dialog = session.guard((job: PdfExportDialogJob) => handler.dialog(job));
      const run = session.guard((job: PdfExportJob) => handler.run(job));
      const progress = session.guard((done: number, total: number) =>
        handler.progress(done, total),
      );
      const format = session.guard((pages: readonly number[]) => handler.format(pages));
      const summary = session.guard((input: PdfExportSummaryInput) => handler.summary(input));
      const parse = session.guard((input: string, total: number) => handler.parse(input, total));
      const pages = session.guard((selection: PdfSelection) => handler.pages(selection));
      const toggle = session.guard(
        (selection: PdfSelection, index: number, anchor: number | null, extend: boolean) =>
          handler.toggle(selection, index, anchor, extend),
      );
      return view.resources.add(
        register(view.id, () => session.isCurrent(view), {
          share: (job) => {
            if (session.isCurrent(view)) share(job);
          },
          open: (job) => {
            if (session.isCurrent(view)) open(job);
          },
          dialog: async (job) => {
            if (session.isCurrent(view)) await dialog(job);
          },
          run: async (job) => {
            if (session.isCurrent(view)) await run(job);
          },
          progress: (done, total) =>
            (session.isCurrent(view) ? progress(done, total) : undefined) ?? "",
          format: (pages) => (session.isCurrent(view) ? format(pages) : undefined) ?? "",
          summary: (input) =>
            (session.isCurrent(view) ? summary(input) : undefined) ?? {
              text: "Export is unavailable.",
              error: true,
              canExport: false,
            },
          parse: (input, total) =>
            (session.isCurrent(view) ? parse(input, total) : undefined) ?? {
              ok: false,
              error: "Export is unavailable.",
            },
          pages: (selection) => (session.isCurrent(view) ? (pages(selection) ?? []) : []),
          toggle: (selection, index, anchor, extend) =>
            session.isCurrent(view) ? (toggle(selection, index, anchor, extend) ?? []) : [],
        }),
      );
    },
  });
}
