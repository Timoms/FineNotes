import type { PluginDefinition } from "../../sdk";

/** Source menus describe intent; the host retains files, insertion, and undo. */
export function insertionPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "insertion",
      name: "Insertion",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["ui", "pickers"],
    },
    create: () => ({
      activate: (context) => {
        const pickers = context.service("pickers");
        const ui = context.service("ui");
        for (const pdf of [false, true]) {
          const label = pdf ? "Insert PDF" : "Insert image";
          ui.toolbar({
            id: pdf ? "insertion/pdf" : "insertion/image",
            legacyToolbarId: pdf ? "pdf" : "image",
            label,
            icon: pdf ? "file-text" : "image",
            hideInPractice: true,
            showCaret: false,
            action: {
              menu: (view) => [
                {
                  kind: "menu-list",
                  id: "sources",
                  label,
                  groups: [{ items: pickers.imageSources(view, pdf) }],
                  run: (id) => pickers.insertImage(view, pdf, id),
                },
              ],
            },
          });
        }
        ui.toolbar({
          id: "insertion/math-symbols",
          legacyToolbarId: "math-symbols",
          label: "Math symbols",
          icon: "sigma",
          hideInPractice: true,
          showCaret: false,
          action: {
            menu: (view) => [
              {
                kind: "symbol-grid",
                id: "symbols",
                label: "Math symbols",
                groups: pickers.symbols(view),
                place: (symbol, at) => pickers.placeSymbol(view, symbol, at),
                practice: () => pickers.practiceSymbols(view),
              },
              {
                kind: "action",
                id: "pop-out",
                label: "Pop out symbol table",
                icon: "external-link",
                presentation: "link",
                closeOnRun: true,
                run: () => pickers.openSymbolWindow(view),
              },
            ],
          },
        });
      },
    }),
  };
}
