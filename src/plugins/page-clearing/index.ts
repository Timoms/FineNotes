import {
  isPluginHostError,
  type PluginDefinition,
  type ViewContext,
  type PageSnapshot,
} from "../../sdk";

/** Clear page strokes without changing other page content. */
export function pageClearingPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-clearing",
      name: "Clear page",
      category: "Pages",
      icon: "trash-2",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        const clear = (view: ViewContext, page: PageSnapshot): void => {
          try {
            document.clearPage(view, page.id);
          } catch (error) {
            if (!isPluginHostError(error) || error.code !== "ReadOnly") throw error;
            ui.notice(error.message);
          }
        };
        ui.pageAction({
          id: "page-clearing/sidebar",
          section: "destructive",
          showInPractice: true,
          describe: () => ({ label: "Clear page", icon: "x-circle", warning: true }),
          run: clear,
        });
        ui.toolbar({
          id: "page-clearing/button",
          legacyToolbarId: "clear-page",
          label: "Clear page",
          icon: "eraser",
          action: {
            run: (view) => {
              const page = document.currentPage(view);
              if (page) clear(view, page);
            },
          },
        });
      },
    }),
  };
}
