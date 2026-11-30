import { isPluginHostError, type PluginDefinition } from "../../sdk";

/** Page tabs are document edits; the host chooses their next colour and owns undo. */
export function pageTabsPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-tabs",
      name: "Page tabs",
      category: "Pages",
      icon: "panel-right",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        ui.pageAction({
          id: "page-tabs/sidebar",
          section: "after-contents",
          describe: (_view, page) =>
            page.canTab
              ? { label: page.tabbed ? "Remove page tab" : "Add page tab", icon: "tag" }
              : null,
          run: (view, page) => {
            try {
              document.setPageTab(view, page.id, !page.tabbed);
            } catch (error) {
              if (!isPluginHostError(error) || !["ReadOnly", "Unsupported"].includes(error.code))
                throw error;
              ui.notice(error.message);
            }
          },
        });
      },
    }),
  };
}
