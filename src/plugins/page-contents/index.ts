import {
  isPluginHostError,
  type PageSnapshot,
  type PluginDefinition,
  type ViewContext,
} from "../../sdk";

/** Add, rename or remove page entries in the notebook contents. */
export function pageContentsPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-contents",
      name: "Page contents",
      category: "Pages",
      icon: "list",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        const edit = (operation: () => void): void => {
          try {
            operation();
          } catch (error) {
            if (!isPluginHostError(error) || !["ReadOnly", "InvalidInput"].includes(error.code))
              throw error;
            ui.notice(error.message);
          }
        };
        const prompt = (view: ViewContext, page: PageSnapshot): void => {
          edit(() => {
            document.assertPageEditable(view, page.id);
            ui.promptContentsTitle(view, {
              index: page.index,
              current: page.title,
              submit: (title) => edit(() => document.setPageTitle(view, page.id, title)),
            });
          });
        };
        ui.pageAction({
          id: "page-contents/title",
          slot: "contents-title",
          section: "contents",
          describe: (_view, page) => ({
            label: page.title === undefined ? "Add to contents" : "Rename in contents",
            contentsLabel: "Rename",
            icon: page.title === undefined ? "list-plus" : "pencil",
          }),
          run: prompt,
        });
        ui.pageAction({
          id: "page-contents/remove",
          slot: "contents-remove",
          section: "contents",
          describe: (_view, page) =>
            page.title === undefined ? null : { label: "Remove from contents", icon: "list-x" },
          run: (view, page) => edit(() => document.setPageTitle(view, page.id, null)),
        });
        ui.sectionAction({
          id: "page-contents/rename-section",
          label: "Rename",
          icon: "pencil",
          run: (view, page, section) =>
            edit(() => {
              document.assertPageEditable(view, page.id);
              ui.promptContentsTitle(view, {
                index: page.index,
                current: section.title,
                section: true,
                submit: (title) =>
                  edit(() => document.setSectionTitle(view, page.id, section.id, title)),
              });
            }),
        });
        ui.sectionAction({
          id: "page-contents/remove-section",
          label: "Remove from contents",
          icon: "list-x",
          run: (view, page, section) =>
            edit(() => document.setSectionTitle(view, page.id, section.id, null)),
        });
        ui.toolbar({
          id: "page-contents/button",
          legacyToolbarId: "page-title",
          label: "Add or rename in contents",
          icon: "list",
          action: {
            run: (view) => {
              const page = document.currentPage(view);
              if (page) prompt(view, page);
            },
          },
        });
      },
    }),
  };
}
