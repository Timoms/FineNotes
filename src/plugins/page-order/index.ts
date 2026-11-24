import { isPluginHostError, type PluginDefinition } from "../../sdk";

/** Reorder pages through undoable host edits. */
export function pageOrderPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-order",
      name: "Page order",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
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
      },
    }),
  };
}
