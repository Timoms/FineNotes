import type { PluginDefinition, ViewContext } from "../../sdk";

/** Copy links to the current page or a sidebar thumbnail. */
export function pageLinksPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-links",
      name: "Page links",
      category: "Pages",
      icon: "link",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui", "commands"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        const copyCurrentPage = (view: ViewContext): void => {
          const page = document.currentPage(view);
          if (page) document.copyPageLink(view, page.id);
        };
        context.service("commands").register({
          id: "page-links/copy",
          legacyObsidianId: "copy-page-link",
          label: "Copy link to current page",
          available: (view) => view !== null,
          run: (view) => {
            if (view) copyCurrentPage(view);
          },
        });
        ui.pageAction({
          id: "page-links/sidebar",
          section: "after-details",
          describe: () => ({ label: "Copy link to page", icon: "link" }),
          run: (view, page) => document.copyPageLink(view, page.id),
        });
        ui.toolbar({
          id: "page-links/button",
          legacyToolbarId: "copy-page-link",
          label: "Copy link to page",
          icon: "link",
          action: { run: copyCurrentPage },
        });
      },
    }),
  };
}
