import type {
  Control,
  PluginDefinition,
  RulerPointerContext,
  RulerPointerRoute,
  RulerMoveJob,
  RulerFinishJob,
  RulerTouchJob,
  RulerSettings,
  ViewContext,
} from "../../sdk";

const KINDS = ["ruler", "triangle", "protractor"] as const;
const THEMES = ["clear", "light", "dark", "school"] as const;
const UNITS = ["cm", "inch"] as const;
const SNAPS = ["off", 5, 15, 30, 45] as const;

export function rulerPointerRoute(context: RulerPointerContext): RulerPointerRoute {
  return context.hit || context.active ? "drag" : context.inkTool ? "guide" : "free";
}

export function rulerPointerMove(job: RulerMoveJob): void {
  if (job.dragging) {
    job.dragRuler();
    return;
  }
  if (job.guided || job.zooming) return;
  const index = job.findObstruction();
  if (index !== -1) job.stopBefore(index);
}

export function rulerPointerFinish(job: RulerFinishJob): void {
  if (!job.guided && job.obstructed()) job.useLast();
}

export function rulerTouch(job: RulerTouchJob): void {
  if (job.phase === "pan") job.pan();
  else if (job.phase === "pinch") job.transform();
  else job.saveSettings();
}

function choose<T extends string>(value: string, choices: readonly T[]): T {
  const choice = choices.find((item) => item === value);
  if (choice === undefined) throw new Error(`Unknown choice "${value}"`);
  return choice;
}

/** The production ruler menu; drawing and instrument gestures remain host-owned. */
export function rulerPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "ruler",
      name: "Ruler",
      category: "Drawing",
      icon: "ruler",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ruler", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const ruler = context.service("ruler");
        context.onView((view) => {
          ruler.registerPointer(view, {
            toggle: () => ruler.setVisible(view, !ruler.read(view).visible),
            start: rulerPointerRoute,
            move: rulerPointerMove,
            finish: rulerPointerFinish,
            touch: rulerTouch,
          });
        });
        const settings = (view: ViewContext): readonly Control[] => {
          const current = () => ruler.read(view).settings;
          const change = (patch: Partial<RulerSettings>): void =>
            ruler.configure(view, { ...current(), ...patch });
          return [
            {
              kind: "action",
              id: "hide",
              label: "Hide ruler",
              icon: "eye-off",
              closeOnRun: true,
              run: () => ruler.setVisible(view, false),
            },
            {
              kind: "choice-cards",
              id: "kind",
              label: "Ruler type",
              choices: [
                { id: "ruler", label: "Straight", graphic: "ruler" },
                { id: "triangle", label: "Triangle", graphic: "triangle" },
                { id: "protractor", label: "Degrees", graphic: "protractor" },
              ],
              read: () => current().kind,
              change: (value) => change({ kind: choose(value, KINDS) }),
            },
            {
              kind: "select",
              id: "theme",
              label: "Theme",
              compact: true,
              choices: [
                { id: "clear", label: "Clear" },
                { id: "light", label: "Light" },
                { id: "dark", label: "Dark" },
                { id: "school", label: "School" },
              ],
              read: () => current().theme,
              change: (value) => change({ theme: choose(value, THEMES) }),
            },
            {
              kind: "select",
              id: "unit",
              label: "Units",
              compact: true,
              choices: [
                { id: "cm", label: "Centimetres" },
                { id: "inch", label: "Inches" },
              ],
              read: () => current().unit,
              change: (value) => change({ unit: choose(value, UNITS) }),
            },
            {
              kind: "note",
              id: "hint",
              text: "Pinch to resize. Triangle markings use centimetres.",
            },
            {
              kind: "select",
              id: "snap",
              label: "Snapping",
              ariaLabel: "Degree snapping",
              compact: true,
              choices: SNAPS.map((value) => ({
                id: String(value),
                label: value === "off" ? "Off" : `Every ${value}°`,
              })),
              read: () => String(current().degreeSnap),
              change: (value) => {
                const degreeSnap = SNAPS.find((snap) => String(snap) === value);
                if (degreeSnap === undefined) throw new Error(`Unknown snapping "${value}"`);
                change({ degreeSnap });
              },
            },
          ];
        };
        context.service("ui").toolbar({
          id: "ruler/button",
          legacyToolbarId: "ruler",
          label: "Ruler",
          icon: "ruler",
          hideInPractice: true,
          action: {
            accessory: {
              active: (view) => ruler.read(view).visible,
              activate: (view) => ruler.setVisible(view, true),
              options: settings,
            },
          },
        });
      },
    }),
  };
}
