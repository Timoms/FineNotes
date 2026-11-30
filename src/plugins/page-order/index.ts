import { isPluginHostError, type PluginDefinition } from "../../sdk";

/** Reorder pages through undoable host edits. */
export function pageOrderPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-order",
      name: "Page order",
      category: "Pages",
      icon: "arrow-up-down",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        ui.pageMove({
          id: "page-order/drag",
          run: (view, pages, gap) => {
            try {
              document.editPages(view, {
                operation: "move-gap",
                pages: pages.map((page) => page.id),
                expectedRevision: document.snapshot(view).revision,
                gap,
              });
            } catch (error) {
              if (!isPluginHostError(error)) throw error;
              ui.notice(error.message);
            }
          },
        });
        for (const direction of ["up", "down"] as const) {
          ui.pageAction({
            id: `page-order/${direction}`,
            section: "after-template",
            describe: (_view, page) =>
              page.canReorder
                ? {
                    label: direction === "up" ? "Move up" : "Move down",
                    icon: direction === "up" ? "arrow-up" : "arrow-down",
                    disabled: direction === "up" ? page.index === 0 : page.index >= page.count - 1,
                  }
                : null,
            run: (view, page) => {
              try {
                document.movePage(view, page.id, direction);
              } catch (error) {
                if (!isPluginHostError(error) || !["ReadOnly", "Unsupported"].includes(error.code))
                  throw error;
                ui.notice(error.message);
              }
            },
          });
        }
        for (const operation of ["move-start", "move-end"] as const) {
          ui.pageSelectionAction({
            id: `page-order/${operation}`,
            slot: operation,
            run: (view, pages) => {
              try {
                const snapshot = document.snapshot(view);
                document.editPages(view, {
                  operation,
                  pages: pages.map((page) => page.id),
                  expectedRevision: snapshot.revision,
                });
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
