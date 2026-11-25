import type { Control, PluginDefinition } from "../../sdk";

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
          id: "insertion/stickers",
          legacyToolbarId: "stickers",
          label: "Stickers",
          icon: "sticker",
          hideInPractice: true,
          showCaret: false,
          action: {
            menu: (view): readonly Control[] => {
              const state = pickers.stickers(view);
              return [
                {
                  kind: "sticker-picker",
                  id: "stickers",
                  label: "Stickers",
                  ...state,
                  change: (choice) => pickers.insertSticker(view, choice),
                  saveFavorites: (ids) => pickers.saveStickerFavorites(view, ids),
                },
              ];
            },
          },
        });
        ui.toolbar({
          id: "insertion/sticky-notes",
          legacyToolbarId: "sticky-notes",
          label: "Sticky Notes",
          icon: "sticky-note",
          hideInPractice: true,
          showCaret: false,
          action: {
            menu: (view) => [
              {
                kind: "sticky-note-picker",
                id: "sticky-notes",
                label: "Sticky Notes",
                change: (type, color, opacity) =>
                  pickers.insertStickyNote(view, type, color, opacity),
              },
            ],
          },
        });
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
