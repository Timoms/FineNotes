/**
 * Math symbols: the toolbar's symbol menu and its pop-out symbol table, a
 * window that stays open beside the notes. A symbol is tapped in or dragged
 * onto the page; "Teach FineNotes my symbols" opens their practice sheet.
 *
 * Built on the public SDK only. The host keeps the symbol list, drawing a
 * symbol as ink (in the writer's own hand once practised) with undo, and
 * creating the practice file.
 */

import type {
  FloatingPlace,
  FloatingWindowHandle,
  HostMount,
  PickerService,
  PluginDefinition,
  ViewContext,
  ViewHandle,
} from "../../sdk";
import { renderSymbolTable } from "./symbol-table";

export const MATH_SYMBOLS_PLUGIN_ID = "math-symbols";

const TOOLBAR_ITEM = "math-symbols/button";
/** Lays the toolbar menu's table out as the menu's own rows. */
const MENU_CLASS = "finenotes-x-math-symbol-menu";
/** The symbol window's smallest size, px. */
const WINDOW_MIN = { w: 280, h: 310 };

/** The table of `view`'s symbols, wired to put them on its page. */
function drawTable(mount: HostMount, pickers: PickerService, view: ViewContext): void {
  renderSymbolTable(mount, pickers.symbols(view), {
    place: (symbol, at) => pickers.placeSymbol(view, symbol, at),
    practice: () => pickers.practiceSymbols(view),
  });
}

export function mathSymbolsPlugin(): PluginDefinition {
  return {
    manifest: {
      id: MATH_SYMBOLS_PLUGIN_ID,
      name: "Math symbols",
      category: "Utilities",
      icon: "sigma",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui", "pickers"],
    },
    create: () => {
      /** The symbol window open in each notebook view. */
      const windows = new Map<ViewHandle, FloatingWindowHandle>();
      /** Where each view's window was left, while the app runs. */
      const places = new Map<ViewHandle, FloatingPlace>();
      return {
        activate: (context) => {
          const ui = context.service("ui");
          const pickers = context.service("pickers");

          /** Open the view's symbol window, or close it when it is open. */
          const toggleWindow = (view: ViewContext): void => {
            const open = windows.get(view.id);
            if (open?.isOpen) {
              open.dispose();
              return;
            }
            const handle = ui.floatingWindow(
              view,
              {
                className: "finenotes-x-math-window",
                title: "Math symbols",
                label: "Math symbols",
                closeLabel: "Close math symbols",
                minimise: true,
                min: WINDOW_MIN,
                firstPlace: (bounds) => ({
                  x: Math.max(12, bounds.w - 332),
                  y: 76,
                  w: 310,
                  h: Math.min(520, Math.max(WINDOW_MIN.h, bounds.h - 110)),
                }),
                place: () => places.get(view.id) ?? null,
                savePlace: (place) => places.set(view.id, place),
                toolbarItem: TOOLBAR_ITEM,
                closed: () => {
                  if (windows.get(view.id) === handle) windows.delete(view.id);
                },
              },
              (mount) => drawTable(mount, pickers, view),
            );
            windows.set(view.id, handle);
          };

          ui.toolbar({
            id: TOOLBAR_ITEM,
            legacyToolbarId: "math-symbols",
            label: "Math symbols",
            icon: "sigma",
            hideInPractice: true,
            showCaret: false,
            action: {
              menu: (view) => [
                {
                  kind: "mount",
                  id: "symbols",
                  label: "Math symbols",
                  render: (mount) => {
                    mount.element.addClass(MENU_CLASS);
                    drawTable(mount, pickers, view);
                  },
                },
                {
                  kind: "action",
                  id: "pop-out",
                  label: "Pop out symbol table",
                  icon: "external-link",
                  presentation: "link",
                  closeOnRun: true,
                  run: () => toggleWindow(view),
                },
              ],
            },
          });
        },
        deactivate: () => {
          // The host closes the windows with the plugin; forget them.
          windows.clear();
        },
      };
    },
  };
}
