/**
 * Calculator: the toolbar's calculator button and the calculator window
 * (keys, history per notebook, symbolic working, the graph pane).
 *
 * Built on the public SDK only. The host's
 * `calculator` capability keeps what only FineNotes can do: putting a result
 * on the page (ink or a text box, one undo step), the notebook's graph and its
 * graph window, and Edit graph on a page's graph, which opens this
 * calculator through `calculator.graphEditor`.
 */

import type { PluginDefinition, ViewContext, ViewHandle } from "../../sdk";
import {
  CalculatorWindow,
  type CalculatorOptions,
  type CalculatorServices,
} from "./calculator-window";

export const CALCULATOR_PLUGIN_ID = "calculator";

export function calculatorPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Calculator preferences are unavailable");
        return [
          {
            kind: "select",
            id: "angle",
            label: "Angle units",
            choices: [
              { id: "deg", label: "Degrees" },
              { id: "rad", label: "Radians" },
            ],
            read: () => preferences.get("calculator").prefs.angle,
            change: (value) => {
              if (value !== "deg" && value !== "rad") throw new Error("Invalid angle unit");
              const data = preferences.get("calculator");
              return preferences.set("calculator", {
                ...data,
                prefs: { ...data.prefs, angle: value },
              });
            },
          },
          {
            kind: "toggle",
            id: "fractions",
            label: "Exact fractions",
            read: () => preferences.get("calculator").prefs.fractions,
            change: (fractions) => {
              const data = preferences.get("calculator");
              return preferences.set("calculator", {
                ...data,
                prefs: { ...data.prefs, fractions },
              });
            },
          },
          {
            kind: "number",
            id: "ink-height",
            label: "Inserted handwriting height",
            hint: "Height in millimetres for calculator expressions and answers inserted as strokes.",
            min: 4,
            max: 16,
            step: 0.5,
            read: () => preferences.get("calculatorInkHeight"),
            change: (value) => preferences.set("calculatorInkHeight", value),
          },
        ];
      },
    },
    manifest: {
      id: CALCULATOR_PLUGIN_ID,
      name: "Calculator",
      category: "Utilities",
      icon: "calculator",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui", "calculator", "preferences"],
    },
    create: () => {
      /** The calculator open in each notebook view: one at a time per view. */
      const open = new Map<ViewHandle, CalculatorWindow>();
      return {
        activate: (context) => {
          const services: CalculatorServices = {
            ui: context.service("ui"),
            calculator: context.service("calculator"),
            preferences: context.service("preferences"),
          };

          /** Close the view's calculator, if any, and open a new one. */
          const openCalculator = (view: ViewContext, options: CalculatorOptions = {}): void => {
            open.get(view.id)?.close();
            const calculator = new CalculatorWindow(view, services, {
              ...options,
              closed: () => {
                if (open.get(view.id) === calculator) open.delete(view.id);
              },
            });
            open.set(view.id, calculator);
          };

          services.ui.toolbar({
            id: "calculator/button",
            legacyToolbarId: "calculator",
            label: "Calculator",
            icon: "calculator",
            hideInPractice: true,
            showCaret: false,
            action: {
              // A second tap closes it, as its cross does.
              run: (view) => {
                const current = open.get(view.id);
                if (current?.isOpen) current.close();
                else openCalculator(view);
              },
            },
          });

          services.calculator.graphEditor({
            editLine: (view, id) => openCalculator(view, { editLine: id }),
            editGraph: (view, graph) => openCalculator(view, { editGraph: graph }),
          });
        },
        deactivate: () => {
          // The host closes the windows with the plugin; forget them.
          open.clear();
        },
      };
    },
  };
}
