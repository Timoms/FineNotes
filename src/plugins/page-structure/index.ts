import {
  isPluginHostError,
  type PageSnapshot,
  type PluginDefinition,
  type ViewContext,
} from "../../sdk";

/** Undoable page duplication and deletion. */
export function pageStructurePlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-structure",
      name: "Page structure",
      category: "Pages",
      icon: "layers",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        for (const operation of ["duplicate", "delete"] as const) {
          const run = (view: ViewContext, page: PageSnapshot): void => {
            try {
              if (operation === "duplicate") document.duplicatePage(view, page.id);
              else document.deletePage(view, page.id);
            } catch (error) {
              if (!isPluginHostError(error) || !["ReadOnly", "Unsupported"].includes(error.code))
                throw error;
              ui.notice(error.message);
            }
          };
          ui.pageAction({
            id: `page-structure/${operation}`,
            section: operation === "duplicate" ? "after-add" : "destructive",
            describe: (_view, page) =>
              operation === "duplicate"
                ? page.canDuplicate
                  ? { label: "Duplicate page", icon: "copy" }
                  : null
                : {
                    label: "Delete page",
                    icon: "trash-2",
                    warning: true,
                    disabled: page.count <= 1,
                  },
            run,
          });
          ui.toolbar({
            id: `page-structure/${operation}-button`,
            legacyToolbarId: `${operation}-page`,
            label: operation === "duplicate" ? "Duplicate page" : "Delete page",
            icon: operation === "duplicate" ? "copy" : "trash-2",
            action: {
              run: (view) => {
                const page = document.currentPage(view);
                if (page) run(view, page);
              },
            },
          });
          ui.pageSelectionAction({
            id: `page-structure/${operation}-selection`,
            slot: operation,
            run: async (view, pages) => {
              const count = pages.length;
              const revision = document.snapshot(view).revision;
              if (operation === "delete") {
                const what = count === 1 ? "this page" : `these ${count} pages`;
                const yes = await ui.confirm(view, {
                  title: count === 1 ? "Delete 1 page?" : `Delete ${count} pages?`,
                  message: `Everything on ${what} goes with it. Undo (Cmd/Ctrl+Z) brings it back.`,
                  cta: "Delete",
                });
                if (!yes || view.resources.signal.aborted) return;
              }
              try {
                document.editPages(view, {
                  operation,
                  pages: pages.map((page) => page.id),
                  expectedRevision: revision,
                });
                if (operation === "delete")
                  ui.notice(
                    `Deleted ${count === 1 ? "1 page" : `${count} pages`}. Undo (Cmd/Ctrl+Z) brings ${count === 1 ? "it" : "them"} back.`,
                  );
              } catch (error) {
                if (
                  !isPluginHostError(error) ||
                  !["ReadOnly", "Unsupported", "Conflict", "InvalidInput"].includes(error.code)
                )
                  throw error;
                ui.notice(error.message);
              }
            },
          });
        }
      },
    }),
  };
}
