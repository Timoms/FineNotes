import type {
  Control,
  PenGestureSettings,
  PenStartJob,
  PenKind,
  PenService,
  PluginDefinition,
  ViewContext,
} from "../../sdk";
import { savedPenControls } from "./saved-pens";

export function startPen(job: PenStartJob): void {
  if (job.current && !job.textMark() && job.current) job.beginInk();
}

const PEN_TYPES: readonly { id: PenKind; label: string }[] = [
  { id: "fountain", label: "Fountain pen" },
  { id: "ball", label: "Ball pen" },
  { id: "brush", label: "Brush pen" },
  { id: "calligraphy", label: "Calligraphy pen" },
  { id: "highlighter", label: "Highlighter" },
];

function penLabel(type: PenKind): string {
  return PEN_TYPES.find((pen) => pen.id === type)?.label ?? type;
}

function gestureToggle(
  pen: PenService,
  view: ViewContext,
  key: Exclude<keyof PenGestureSettings, "rotationDegrees">,
  label: string,
  disabled?: () => boolean,
): Control {
  return {
    kind: "toggle",
    id: key,
    label,
    presentation: "switch",
    read: () => {
      const gestures = pen.read(view).gestures;
      return key === "scribbleErasesAll"
        ? gestures.scribbleErase && gestures.scribbleErasesAll
        : gestures[key];
    },
    change: (value) => pen.change(view, { kind: "gestures", value: { [key]: value } }),
    disabled,
  };
}

function penOptions(pen: PenService, view: ViewContext): readonly Control[] {
  const practice = pen.read(view).practice;
  const gestures = (): PenGestureSettings => pen.read(view).gestures;
  const types: Control[] = [
    {
      kind: "graphic-choices",
      id: "types",
      label: "Pen type",
      read: () => {
        const state = pen.read(view);
        return {
          selected: state.pen.type,
          choices: PEN_TYPES.filter((type) => !state.practice || type.id !== "highlighter").map(
            (type) => ({
              id: type.id,
              label: type.label,
              style: type.id,
              color: state.typeColors[type.id],
            }),
          ),
        };
      },
      change: (value) => {
        const type = PEN_TYPES.find((candidate) => candidate.id === value);
        if (!type) throw new Error(`Unknown pen type "${value}"`);
        pen.change(view, { kind: "type", value: type.id });
      },
      closeOnChange: true,
    },
  ];
  if (!practice) {
    types.push(
      { kind: "divider", id: "type-divider" },
      {
        kind: "submenu",
        id: "settings",
        label: "Pen settings",
        heading: () => `${penLabel(pen.read(view).pen.type)} settings`,
        presentation: "link",
        icon: "sliders-horizontal",
        children: [
          {
            kind: "number",
            id: "stabilization",
            label: "Stroke stabilization",
            ariaLabel: "Stroke stabilization",
            min: 0,
            max: 100,
            step: 1,
            suffix: "%",
            presentation: "compact",
            hint: "Steadies a shaky hand as you write. Higher settings trail the pen a little and round off small loops.",
            read: () => pen.read(view).stabilization,
            disabled: () => !pen.read(view).canStabilize,
            change: (value) => pen.change(view, { kind: "stabilization", value }),
          },
        ],
      },
      {
        kind: "submenu",
        id: "gestures",
        label: "Pen gestures",
        presentation: "link",
        icon: "signature",
        children: [
          {
            kind: "group",
            id: "line-gestures",
            label: "Line gestures",
            presentation: "switch-list",
            children: [
              gestureToggle(pen, view, "straightenLines", "Straighten lines"),
              gestureToggle(
                pen,
                view,
                "rotateStrokesToDegree",
                "Rotate strokes to degree",
                () => !gestures().straightenLines,
              ),
              {
                kind: "number",
                id: "rotationDegrees",
                label: "Angle interval",
                ariaLabel: "Rotation interval in degrees",
                min: 1,
                max: 90,
                step: 1,
                suffix: "°",
                presentation: "degree",
                commit: "change",
                read: () => gestures().rotationDegrees,
                disabled: () => !gestures().straightenLines || !gestures().rotateStrokesToDegree,
                change: (rotationDegrees) =>
                  pen.change(view, { kind: "gestures", value: { rotationDegrees } }),
              },
            ],
          },
          {
            kind: "group",
            id: "erase-gestures",
            label: "Erase gestures",
            presentation: "switch-list",
            children: [
              gestureToggle(pen, view, "scribbleErase", "Scribble to erase"),
              gestureToggle(
                pen,
                view,
                "scribbleErasesAll",
                "Erase shapes and highlighter",
                () => !gestures().scribbleErase,
              ),
            ],
          },
          {
            kind: "note",
            id: "scribble-hint",
            text: "Erase handwriting and drawings by scribbling over them.",
          },
          {
            kind: "group",
            id: "lasso-gestures",
            label: "Lasso gestures",
            presentation: "switch-list",
            children: [gestureToggle(pen, view, "circleLasso", "Circle to lasso")],
          },
          {
            kind: "note",
            id: "lasso-hint",
            text: "Draw around anything, then hold the pen on the loop to select it and move it.",
          },
        ],
      },
    );
  }
  const controls: Control[] = [
    { kind: "toolbar-label", id: "color-heading", label: "Colour" },
    {
      kind: "color-strip",
      id: "colors",
      label: "Pen color hue",
      read: () => {
        const state = pen.read(view);
        return {
          color: state.pen.color,
          swatches: state.swatches,
          themeColor: state.themeColor,
          canPin: state.canPin,
        };
      },
      change: (value) => pen.change(view, { kind: "color", value }),
      pin: (slot, value) => pen.change(view, { kind: "color-pin", slot, value }),
    },
    { kind: "divider", id: "color-divider" },
    { kind: "toolbar-label", id: "type-heading", label: "Pen type" },
    {
      kind: "submenu",
      id: "type-menu",
      label: "Pen type",
      presentation: "pen",
      graphic: () => {
        const current = pen.read(view).pen;
        return { style: current.type, color: current.color, label: penLabel(current.type) };
      },
      children: types,
    },
    { kind: "divider", id: "type-width-divider" },
    { kind: "toolbar-label", id: "width-heading", label: "Stroke width" },
    {
      kind: "size-picker",
      id: "width",
      label: "Stroke width",
      appearance: "stroke",
      read: () => {
        const state = pen.read(view);
        return {
          value: state.pen.size,
          quick: state.quickWidths,
          presets: state.widthPresets,
          stops: state.widthStops,
          defaultValue: state.defaultWidth,
          previewScale: state.previewScale,
          stroke: {
            style: state.pen.type,
            color: state.pen.color,
            scale: state.strokeScale,
            floor: state.widthFloor,
          },
        };
      },
      format: (width) => pen.formatWidth(width),
      change: (value) => pen.change(view, { kind: "width", value }),
    },
  ];
  if (!practice) {
    controls.push(
      { kind: "divider", id: "width-auto-divider" },
      {
        kind: "toggle",
        id: "auto-shape",
        label: "Auto shape",
        presentation: "icon",
        icon: "shape-auto",
        read: () => pen.read(view).autoShape,
        change: (value) => pen.change(view, { kind: "auto-shape", value }),
      },
      { kind: "divider", id: "auto-saved-divider" },
      {
        kind: "submenu",
        id: "saved",
        label: "Saved pens (1–8)",
        presentation: "icon",
        icon: "star",
        children: [
          {
            kind: "graphic-choices",
            id: "saved-list",
            label: "Saved pens",
            emptyText: "No saved pens yet.",
            read: () => {
              const state = pen.read(view);
              return {
                selected: state.savedMatches.map(String),
                choices: state.savedPens.map((saved, index) => ({
                  id: String(index),
                  label: pen.formatPreset(saved),
                  style: saved.type,
                  color: saved.color,
                  shortcut: String(index + 1),
                })),
              };
            },
            change: (id) => pen.change(view, { kind: "select-saved", index: Number(id) }),
            closeOnChange: true,
          },
          { kind: "divider", id: "saved-divider" },
          {
            kind: "action",
            id: "save",
            label: "Save current pen",
            presentation: "link",
            state: () => {
              const state = pen.read(view);
              return {
                label:
                  state.savedMatches.length > 0
                    ? "This pen is saved"
                    : state.savedPens.length >= 8
                      ? "Saved pens are full (8)"
                      : "Save current pen",
                disabled: !state.canSave || state.savedPens.length >= 8,
              };
            },
            run: () => pen.change(view, { kind: "save-current" }),
          },
          {
            kind: "action",
            id: "edit-saved",
            label: "Edit saved pens",
            presentation: "link",
            icon: "chevron-right",
            state: () => ({ label: "Edit saved pens", disabled: !pen.read(view).canEditSaved }),
            run: () => pen.change(view, { kind: "edit-saved" }),
            closeOnRun: true,
          },
        ],
      },
    );
  }
  return controls;
}

/** Pen menus and presets; the host retains the handwriting pipeline. */
export function penPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: (context) => {
        const { preferences } = context;
        if (!preferences) throw new Error("Pen preferences are unavailable");
        return [
          savedPenControls(context),
          {
            kind: "toggle",
            id: "hold",
            label: "Hold to make shapes",
            read: () => preferences.get("drawAndHold"),
            change: (value) => preferences.set("drawAndHold", value),
          },
          {
            kind: "note",
            id: "hold-help",
            text: "Draw a rough line, circle or polygon in one stroke and keep the pen still at the end: it snaps to a clean shape, which you can still resize and rotate before lifting.",
          },
          {
            kind: "toggle",
            id: "pressure",
            label: "Pressure-sensitive pens",
            read: () => preferences.get("pressureWidth"),
            change: (value) => preferences.set("pressureWidth", value),
          },
          {
            kind: "note",
            id: "pressure-help",
            text: "Turn this on to tell the pens apart: the Fountain pen gets wider the harder you press, the Brush pen swells and tapers much more, and the Ball pen stays even. Off, every pen draws one even width, which is the smoothest to write with.",
          },
          {
            kind: "toggle",
            id: "cleanup",
            label: "Clean up handwriting",
            read: () => preferences.get("handwritingCleanup"),
            change: (value) => preferences.set("handwritingCleanup", value),
          },
          {
            kind: "note",
            id: "cleanup-help",
            text: "Gently reduces sampling wobble while preserving stroke shape.",
          },
          {
            kind: "select",
            id: "cursor",
            label: "Cursor over the page",
            choices: [
              { id: "ink", label: "Ink dot" },
              { id: "crosshair", label: "Crosshair" },
              { id: "arrow", label: "Arrow" },
            ],
            read: () => preferences.get("penCursor"),
            change: (value) => {
              if (value !== "ink" && value !== "crosshair" && value !== "arrow")
                throw new Error("Invalid cursor");
              return preferences.set("penCursor", value);
            },
          },
          {
            kind: "note",
            id: "cursor-help",
            text: "On a computer, the pointer over the page while a pen, the highlighter or the laser is in hand: a dot in the ink colour as wide as the pen writes, a small crosshair, or the arrow.",
          },
          {
            kind: "select",
            id: "barrel",
            label: "Stylus side button",
            choices: [
              { id: "erase", label: "Erase" },
              { id: "lasso", label: "Lasso select" },
              { id: "pan", label: "Move the page" },
              { id: "none", label: "Nothing" },
            ],
            read: () => preferences.get("barrelButton"),
            change: (value) => {
              if (value !== "erase" && value !== "lasso" && value !== "pan" && value !== "none")
                throw new Error("Invalid button action");
              return preferences.set("barrelButton", value);
            },
          },
          {
            kind: "note",
            id: "barrel-help",
            text: "What a pen tablet's side button does while you write with it. The eraser end of the pen always erases.",
          },
          {
            kind: "number",
            id: "highlighter-opacity",
            label: "Highlighter opacity",
            min: 10,
            max: 100,
            step: 5,
            suffix: "%",
            read: () => Math.round(preferences.get("highlighterAlpha") * 100),
            change: (value) => preferences.set("highlighterAlpha", value / 100),
          },
          {
            kind: "toggle",
            id: "straight-highlighter",
            label: "Straighten highlighter strokes",
            read: () => preferences.get("straightHighlighter"),
            change: (value) => preferences.set("straightHighlighter", value),
          },
          {
            kind: "note",
            id: "straight-help",
            text: "A highlighter stroke drawn along a line becomes a perfectly straight line when you lift the pen. While you draw it follows your hand, and a curve stays as you drew it.",
          },
        ];
      },
    },
    manifest: {
      id: "pen",
      name: "Pen",
      category: "Drawing",
      icon: "pen-tool",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["nativeTools", "pen", "ui", "preferences"],
    },
    create: () => ({
      activate: (context) => {
        const pen = context.service("pen");
        const tools = context.service("nativeTools");
        context.onView((view) => {
          tools.own(view, "pen");
          pen.registerStart(view, startPen);
          pen.registerGesturePolicy(
            view,
            (state) =>
              state.enabled &&
              state.kind !== "recognized-line" &&
              (state.kind === "auto-shape" || state.kind === "hold-shape" || state.kind === "circle"
                ? !state.practice
                : true),
          );
        });
        context.service("ui").toolbar({
          id: "pen/button",
          legacyToolbarId: "pen",
          label: "Pen (P or W)",
          optionsTitle: "Pen options",
          icon: "pen-tool",
          showCaret: false,
          action: {
            selectable: {
              active: (view) => tools.active(view, "pen") && pen.read(view).mainSelected,
              activate: (view) => tools.select(view, "pen"),
              options: (view) => penOptions(pen, view),
            },
          },
        });
      },
    }),
  };
}
