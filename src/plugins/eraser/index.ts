import type {
  EraserDabJob,
  EraserGestureJob,
  EraserFilter,
  EraserMode,
  PluginDefinition,
} from "../../sdk";

const MODES: readonly {
  mode: EraserMode;
  id: string;
  alias: string;
  label: string;
  icon: string;
}[] = [
  {
    mode: "standard",
    id: "eraser/standard",
    alias: "eraser",
    label: "Standard eraser",
    icon: "eraser",
  },
  {
    mode: "stroke",
    id: "eraser/stroke",
    alias: "eraser-stroke",
    label: "Whole stroke eraser",
    icon: "delete",
  },
  {
    mode: "ruled",
    id: "eraser/ruled",
    alias: "eraser-line",
    label: "Line eraser",
    icon: "list-minus",
  },
];

const FILTERS: readonly EraserFilter[] = ["all", "highlighter", "pen"];

export function eraseDab(job: EraserDabJob): boolean {
  if (!job.current) return false;
  if (job.mode === "ruled" && job.first) job.startRuled();
  if (!job.current) return false;
  return job.sweep(job.ruled ? "ruled" : job.mode === "stroke" ? "stroke" : "standard");
}

export function eraseGesture(job: EraserGestureJob): void {
  if (!job.current) return;
  if (job.phase === "down") {
    job.reset();
    if (job.current && job.dab()) job.repaint();
  } else if (job.phase === "move") {
    if (job.dab()) job.repaint();
  } else if (job.phase === "up") {
    job.commit();
  } else {
    job.reset();
    if (!job.current) return;
    job.end();
    job.repaint();
  }
}

/** Eraser options; hit testing, stroke edits and undo remain host-owned. */
export function eraserPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Eraser preferences are unavailable");
        return [
          {
            kind: "select",
            id: "mode",
            label: "Default eraser",
            choices: MODES.map(({ mode, label }) => ({ id: mode, label })),
            read: () => preferences.get("eraserMode"),
            change: (value) => {
              const mode = MODES.find((mode) => mode.mode === value)?.mode;
              if (!mode) throw new Error("Invalid eraser mode");
              return preferences.set("eraserMode", mode);
            },
          },
          {
            kind: "number",
            id: "size",
            label: "Eraser size",
            hint: "Diameter in page pixels.",
            min: 4,
            max: 80,
            step: 1,
            read: () => preferences.get("eraserSize"),
            change: (value) => preferences.set("eraserSize", value),
          },
          {
            kind: "select",
            id: "filter",
            label: "Erase",
            hint: "Pictures and text boxes are never erased.",
            choices: [
              { id: "all", label: "Pen and highlighter" },
              { id: "pen", label: "Pen only" },
              { id: "highlighter", label: "Highlighter only" },
            ],
            read: () => preferences.get("eraserFilter"),
            change: (value) => {
              if (value !== "all" && value !== "pen" && value !== "highlighter")
                throw new Error("Invalid eraser filter");
              return preferences.set("eraserFilter", value);
            },
          },
        ];
      },
    },
    manifest: {
      id: "eraser",
      name: "Eraser",
      category: "Drawing",
      icon: "eraser",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["nativeTools", "eraser", "ui", "preferences"],
    },
    create: () => ({
      activate: (context) => {
        const eraser = context.service("eraser");
        const tools = context.service("nativeTools");
        context.onView((view) => {
          tools.own(view, "eraser");
          eraser.registerDab(view, eraseDab);
          eraser.registerGesture(view, eraseGesture);
        });
        for (const spec of MODES) {
          context.service("ui").toolbar({
            id: spec.id,
            legacyToolbarId: spec.alias,
            label: spec.label,
            optionsTitle: "Eraser tools",
            icon: spec.icon,
            action: {
              selectable: {
                active: (view) =>
                  tools.active(view, "eraser") && eraser.read(view).mode === spec.mode,
                activate: (view) => {
                  eraser.setMode(view, spec.mode);
                  tools.select(view, "eraser");
                },
                options: (view) => [
                  {
                    kind: "size-picker",
                    id: "size",
                    label: "Eraser size",
                    read: () => {
                      const state = eraser.read(view);
                      return {
                        value: state.size,
                        quick: state.quickSizes,
                        presets: state.presets,
                        stops: state.stops,
                        defaultValue: state.defaultSize,
                        previewScale: state.previewScale,
                      };
                    },
                    format: (value) => eraser.formatSize(value),
                    change: (value) => eraser.setSize(view, value),
                  },
                  {
                    kind: "switch-menu",
                    id: "filter",
                    label: "Eraser erases",
                    heading: "What the eraser erases",
                    hint: "Pictures and text boxes are never erased.",
                    fallback: { id: "all", label: "All ink", icon: "layers" },
                    choices: [
                      {
                        id: "highlighter",
                        label: "Erase highlighter only",
                        currentLabel: "Highlighter only",
                        icon: "highlighter",
                      },
                      {
                        id: "pen",
                        label: "Erase pen only",
                        currentLabel: "Pen only",
                        icon: "pen-line",
                      },
                    ],
                    read: () => eraser.read(view).filter,
                    change: (value) => {
                      const filter = FILTERS.find((candidate) => candidate === value);
                      if (!filter) throw new Error(`Unknown eraser filter "${value}"`);
                      eraser.setFilter(view, filter);
                    },
                  },
                ],
              },
            },
          });
        }
      },
    }),
  };
}
