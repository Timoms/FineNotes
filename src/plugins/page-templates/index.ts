import type {
  Control,
  InsertPosition,
  PageHandle,
  PickerService,
  PluginDefinition,
  ViewContext,
} from "../../sdk";

function templates(
  pickers: PickerService,
  view: ViewContext,
  page: PageHandle,
  initial: InsertPosition,
): readonly Control[] {
  const picker = pickers.templates(view, page);
  let position = initial;
  return [
    {
      kind: "option-choices",
      id: "position",
      label: "Insert page",
      layout: "row",
      choices: [
        { id: "before", label: "Before" },
        { id: "after", label: "After" },
        { id: "last", label: "Last page" },
      ],
      read: () => [position],
      change: (id) => {
        if (id !== "before" && id !== "after" && id !== "last")
          throw new Error("Invalid page position");
        position = id;
      },
    },
    {
      kind: "markdown",
      id: "hint",
      markdown: "Recent templates\n\nTemplates shown here keep the current page's size.",
    },
    {
      kind: "preview-choices",
      id: "templates",
      label: "Recent templates",
      read: () => ({ choices: picker.choices }),
      change: (id) => picker.add(id, position),
      closeOnChange: true,
    },
    {
      kind: "action",
      id: "more",
      label: "More from templates…",
      icon: "layout-template",
      presentation: "link",
      closeOnRun: true,
      run: () => picker.more(position),
    },
  ];
}

function coverOptions(
  pickers: PickerService,
  view: ViewContext,
  page: PageHandle,
): readonly Control[] {
  const picker = pickers.cover(view, page);
  return [
    {
      kind: "preview-choices",
      id: "designs",
      label: "Cover design",
      read: () => picker.read(),
      change: (id) => picker.change(id, picker.read().color),
    },
    {
      kind: "swatches",
      id: "colors",
      label: "Cover colour",
      choices: picker.read().colors,
      read: () => picker.read().color,
      change: (color) => picker.change(picker.read().selected, color),
    },
  ];
}

export function pageTemplatesPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-templates",
      name: "Page templates",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["ui", "document", "pickers"],
    },
    create: () => ({
      activate: (context) => {
        const ui = context.service("ui");
        const pickers = context.service("pickers");
        const document = context.service("document");
        ui.toolbar({
          id: "page-templates/button",
          legacyToolbarId: "add-page",
          label: "Add page",
          icon: "plus",
          hideInPractice: true,
          showCaret: false,
          action: {
            menu: (view) => {
              const page = document.currentPage(view);
              if (!page) throw new Error("No current page");
              return templates(pickers, view, page.id, "after");
            },
          },
        });
        ui.toolbar({
          id: "page-templates/change",
          legacyToolbarId: "page-template",
          label: "Change template",
          icon: "layout-template",
          hideInPractice: true,
          action: {
            run: (view) => {
              const page = document.currentPage(view);
              if (!page) throw new Error("No current page");
              if (page.canChangeCover)
                ui.openToolbarMenu(
                  view,
                  "page-templates/change",
                  "Change cover",
                  coverOptions(pickers, view, page.id),
                );
              else pickers.changeTemplate(view, page.id);
            },
          },
        });
        for (const position of ["before", "after"] as const) {
          ui.pageAction({
            id: `page-templates/add-${position}`,
            section: "add",
            describe: (_view, page) =>
              page.canAdd
                ? {
                    label: `Add page ${position}`,
                    icon: position === "before" ? "file-plus" : "file-plus-2",
                  }
                : null,
            menu: (view, page) => templates(pickers, view, page.id, position),
          });
        }
        ui.pageAction({
          id: "page-templates/add-last",
          slot: "add-page",
          describe: (_view, page) => (page.canAdd ? { label: "Add page", icon: "plus" } : null),
          menu: (view, page) => templates(pickers, view, page.id, "last"),
        });
        ui.pageAction({
          id: "page-templates/cover",
          section: "template",
          describe: (_view, page) =>
            page.canChangeCover ? { label: "Change cover", icon: "palette" } : null,
          menu: (view, page) => coverOptions(pickers, view, page.id),
        });
        ui.pageAction({
          id: "page-templates/change-template",
          section: "template",
          describe: (_view, page) =>
            page.canChangeTemplate ? { label: "Change template", icon: "layout-template" } : null,
          run: (view, page) => pickers.changeTemplate(view, page.id),
        });
      },
    }),
  };
}
