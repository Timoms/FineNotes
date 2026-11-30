import {
  isPluginHostError,
  type PageSnapshot,
  type PluginDefinition,
  type ViewContext,
} from "../../sdk";

/** The current-page bookmark action, using the host's undoable document edits. */
export function pageBookmarksPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-bookmarks",
      name: "Page bookmarks",
      category: "Pages",
      icon: "bookmark",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        const toggle = (view: ViewContext, page: PageSnapshot): void => {
          if (!page.canBookmark) return;
          try {
            document.setPageBookmark(view, page.id, !page.bookmarked);
          } catch (error) {
            if (!isPluginHostError(error) || error.code !== "ReadOnly") throw error;
            ui.notice(error.message);
          }
        };
        ui.pageAction({
          id: "page-bookmarks/sidebar",
          slot: "page-ribbon",
          describe: (_view, page) =>
            page.canBookmark
              ? {
                  label: page.bookmarked ? "Remove bookmark" : "Bookmark page",
                  icon: page.bookmarked ? "bookmark-minus" : "bookmark",
                }
              : null,
          run: toggle,
        });
        ui.pageSelectionAction({
          id: "page-bookmarks/selection",
          slot: "bookmark",
          run: (view, pages) => {
            try {
              const snapshot = document.snapshot(view);
              document.editPages(view, {
                operation: "bookmark",
                pages: pages.map((page) => page.id),
                expectedRevision: snapshot.revision,
              });
            } catch (error) {
              if (
                !isPluginHostError(error) ||
                !["ReadOnly", "Conflict", "InvalidInput"].includes(error.code)
              )
                throw error;
              ui.notice(error.message);
            }
          },
        });
        ui.toolbar({
          id: "page-bookmarks/button",
          legacyToolbarId: "bookmark-page",
          label: "Toggle page bookmark",
          icon: "bookmark",
          hideInPractice: true,
          action: {
            run: (view) => {
              const page = document.currentPage(view);
              if (page) toggle(view, page);
            },
          },
        });
      },
    }),
  };
}
