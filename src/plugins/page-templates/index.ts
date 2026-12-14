import type {
  Control,
  InsertPosition,
  PageHandle,
  PluginDefinition,
  TemplateService,
  UiService,
  ViewContext,
} from "../../sdk";
import { openTemplatePicker } from "./template-picker";

/** The "Add page" menu: where to insert, the recent templates, and the full picker. */
function addPageOptions(
  ui: UiService,
  templates: TemplateService,
  view: ViewContext,
  page: PageHandle,
  initial: InsertPosition,
): readonly Control[] {
  const recent = templates.recent(view, page);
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
      read: () => ({ choices: recent.choices }),
      change: (id) => recent.add(id, position),
      closeOnChange: true,
    },
    {
      kind: "action",
      id: "more",
      label: "More from templates…",
      icon: "layout-template",
      presentation: "link",
      closeOnRun: true,
      run: () => openTemplatePicker(ui, templates, view, page, { mode: "add", position }),
    },
  ];
}

function coverOptions(
  templates: TemplateService,
  view: ViewContext,
  page: PageHandle,
): readonly Control[] {
  const picker = templates.cover(view, page);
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
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Template preferences are unavailable");
        return [
          {
            kind: "text",
            id: "folder",
            label: "Templates folder",
            placeholder: "FineNotesX templates",
            hint: "Generated papers and imported paper templates are kept in the Papers subfolder.",
            read: () => preferences.get("templateFolder"),
            change: (value) =>
              preferences.set(
                "templateFolder",
                value
                  .trim()
                  .replace(/\\/g, "/")
                  .replace(/^\/+|\/+$/g, ""),
              ),
          },
          {
            kind: "text",
            id: "gallery",
            label: "Template gallery",
            placeholder: "FineNotes community gallery",
            hint: "Leave empty to use the FineNotes community gallery, or enter another gallery's JSON index URL.",
            read: () => preferences.get("templateGalleryUrl"),
            change: (value) => preferences.set("templateGalleryUrl", value.trim()),
          },
        ];
      },
    },
    manifest: {
      id: "page-templates",
      name: "Page templates",
      category: "Pages",
      icon: "file-plus",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui", "document", "templates", "commands", "preferences"],
    },
    create: () => ({
      activate: (context) => {
        const ui = context.service("ui");
        const templates = context.service("templates");
        const document = context.service("document");
        const commands = context.service("commands");
        const changeTemplate = (view: ViewContext, page: PageHandle): void =>
          openTemplatePicker(ui, templates, view, page, { mode: "change" });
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
              return addPageOptions(ui, templates, view, page.id, "after");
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
                  coverOptions(templates, view, page.id),
                );
              else changeTemplate(view, page.id);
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
            menu: (view, page) => addPageOptions(ui, templates, view, page.id, position),
          });
        }
        ui.pageAction({
          id: "page-templates/add-last",
          slot: "add-page",
          describe: (_view, page) => (page.canAdd ? { label: "Add page", icon: "plus" } : null),
          menu: (view, page) => addPageOptions(ui, templates, view, page.id, "last"),
        });
        ui.pageAction({
          id: "page-templates/cover",
          section: "template",
          describe: (_view, page) =>
            page.canChangeCover ? { label: "Change cover", icon: "palette" } : null,
          menu: (view, page) => coverOptions(templates, view, page.id),
        });
        ui.pageAction({
          id: "page-templates/change-template",
          section: "template",
          describe: (_view, page) =>
            page.canChangeTemplate ? { label: "Change template", icon: "layout-template" } : null,
          run: (view, page) => changeTemplate(view, page.id),
        });

        const saveCurrentPage = async (view: ViewContext): Promise<void> => {
          const page = document.currentPage(view);
          if (page) await templates.savePage(view, page.id);
        };
        ui.toolbar({
          id: "page-templates/save-page-button",
          legacyToolbarId: "save-template",
          label: "Save page as template",
          icon: "file-plus",
          hideInPractice: true,
          action: { run: saveCurrentPage },
        });

        // Offered, as before, only while a notebook is open with a page shown.
        const notebookOpen = (view: ViewContext | null): boolean =>
          view !== null && document.currentPage(view) !== null;
        commands.register({
          id: "page-templates/save-notebook",
          legacyObsidianId: "save-as-template",
          label: "Save notebook as template…",
          available: notebookOpen,
          run: (view) => (view ? templates.saveNotebook(view) : undefined),
        });
        commands.register({
          id: "page-templates/save-page",
          legacyObsidianId: "save-page-as-template",
          label: "Save page as template",
          available: notebookOpen,
          run: (view) => (view ? saveCurrentPage(view) : undefined),
        });
        commands.register({
          id: "page-templates/new-notebook",
          legacyObsidianId: "new-from-template",
          label: "New notebook from template…",
          run: () => templates.newNotebookFromTemplate(),
        });
        commands.register({
          id: "page-templates/gallery",
          legacyObsidianId: "template-gallery",
          label: "Browse template gallery…",
          run: () => templates.openGallery(),
        });
        commands.register({
          id: "page-templates/share",
          legacyObsidianId: "share-template",
          label: "Share a template with the community…",
          run: () => templates.share(),
        });
      },
    }),
  };
}
