import type { PluginDefinition } from "../../sdk";

/** Existing notebook header and page-number controls, backed by host ink history. */
export function pageFurniturePlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-furniture",
      name: "Page furniture",
      category: "Pages",
      icon: "layout-template",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        context.service("ui").notebookFurniture((view) => [
          {
            kind: "select",
            id: "numbers",
            label: "Page numbers",
            hint: "Not on the cover; in exports too.",
            choices: [
              { id: "none", label: "None" },
              { id: "center", label: "Bottom centre" },
              { id: "right", label: "Bottom right" },
            ],
            read: () => document.furniture(view).numbers ?? "none",
            change: (value) => {
              const next = document.furniture(view);
              if (value === "center" || value === "right") next.numbers = value;
              else delete next.numbers;
              document.setFurniture(view, next);
            },
          },
          {
            kind: "text",
            id: "header",
            label: "Header",
            hint: "{title}, {page} and {pages} are filled in.",
            placeholder: "{title}",
            commit: "change",
            read: () => document.furniture(view).header ?? "",
            change: (value) => {
              const next = document.furniture(view);
              if (value.trim()) next.header = value.trim();
              else delete next.header;
              document.setFurniture(view, next);
            },
          },
        ]);
      },
    }),
  };
}
