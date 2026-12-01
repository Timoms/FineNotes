import type {
  Control,
  EditingAction,
  EditingState,
  PluginDefinition,
  ShapeMode,
  ShapePresetJob,
  ShapeService,
  ShapeStyle,
  ShapeStyleOperation,
  ViewContext,
} from "../../sdk";

const GROUPS: readonly (readonly { id: ShapeMode; label: string }[])[] = [
  [
    { id: "rect", label: "Square" },
    { id: "ellipse", label: "Circle" },
    { id: "triangle", label: "Triangle" },
    { id: "diamond", label: "Diamond" },
    { id: "roundrect", label: "Rounded square" },
    { id: "star", label: "Star" },
  ],
  [
    { id: "line", label: "Line: drag from start to end" },
    { id: "arrow", label: "Arrow: drag from tail to tip" },
  ],
  [{ id: "table", label: "Table" }],
];

function shapeOptions(shape: ShapeService, view: ViewContext): readonly Control[] {
  const state = () => shape.read(view);
  const setStyle = (patch: Partial<ShapeStyle>): void => {
    shape.change(view, { kind: "style", value: { ...state().style, ...patch } });
  };
  const setHead = (end: "start" | "end", value: "none" | "open" | "filled"): void => {
    const heads = { ...(state().style.heads ?? { end: "open" as const }) };
    if (value === "none") delete heads[end];
    else heads[end] = value;
    setStyle({ heads });
  };
  const maximum = state().tableMax;
  return [
    { kind: "toolbar-label", id: "type-heading", label: "Shape type" },
    {
      kind: "shape-presets",
      id: "types",
      groups: GROUPS,
      read: () => ({ mode: state().mode, tableSize: state().tableSize }),
      change: (value) => shape.change(view, { kind: "mode", value }),
      tableOptions: [
        {
          kind: "grid-size",
          id: "table-size",
          label: "Table",
          rows: maximum.rows,
          columns: maximum.cols,
          read: () => state().tableSize,
          change: (value) => shape.change(view, { kind: "table-size", value }),
        },
        {
          kind: "group",
          id: "table-options",
          label: "Table options",
          presentation: "switch-list",
          children: [
            {
              kind: "toggle",
              id: "table-header",
              label: "Header row",
              presentation: "switch",
              read: () => state().tableHeader,
              change: (value) => shape.change(view, { kind: "table-header", value }),
            },
          ],
        },
        {
          kind: "note",
          id: "table-hint",
          text: "Then drag it out on the page, or tap to place it",
        },
      ],
    },
    { kind: "divider", id: "color-divider" },
    { kind: "toolbar-label", id: "color-heading", label: "Colour" },
    {
      kind: "color-picker",
      id: "color",
      label: "Shape colour",
      read: () => {
        const current = state();
        return {
          current: current.color,
          extra: current.extraColors,
          recent: current.recentColors,
          notebook: current.notebookColors,
        };
      },
      change: (color, remember) => {
        if (color === null) throw new Error("A shape needs a colour");
        shape.change(view, { kind: "color", value: color, remember });
      },
      ...(state().canPickFromPage ? { pickFromPage: () => shape.pickColorFromPage(view) } : {}),
    },
    { kind: "toolbar-label", id: "style-heading", label: "Style" },
    {
      kind: "submenu",
      id: "style",
      label: "Shape style: fill, line, corners and arrowheads",
      presentation: "shape-style",
      shapeGraphic: () => ({ style: state().style, color: state().color }),
      children: [
        {
          kind: "shape-style-choices",
          id: "fill",
          label: "Fill",
          choices: [
            { id: "none", label: "No fill", graphic: { kind: "fill", value: "none" } },
            { id: "soft", label: "Soft fill", graphic: { kind: "fill", value: "soft" } },
            { id: "solid", label: "Solid fill", graphic: { kind: "fill", value: "solid" } },
          ],
          read: () => ({ selected: state().style.fill ?? "none", color: state().color }),
          change: (fill) => {
            if (fill !== "none" && fill !== "soft" && fill !== "solid")
              throw new Error("Unknown fill");
            setStyle({ fill: fill === "none" ? undefined : fill });
          },
        },
        {
          kind: "shape-style-choices",
          id: "line",
          label: "Line",
          choices: [
            { id: "solid", label: "Solid line", graphic: { kind: "line", value: "solid" } },
            { id: "dash", label: "Dashed line", graphic: { kind: "line", value: "dash" } },
            { id: "dot", label: "Dotted line", graphic: { kind: "line", value: "dot" } },
          ],
          read: () => ({ selected: state().style.dash ?? "solid", color: state().color }),
          change: (dash) => {
            if (dash !== "solid" && dash !== "dash" && dash !== "dot")
              throw new Error("Unknown line style");
            setStyle({ dash: dash === "solid" ? undefined : dash });
          },
        },
        {
          kind: "group",
          id: "corners",
          label: "Corners",
          presentation: "switch-list",
          children: [
            {
              kind: "toggle",
              id: "round",
              label: "Rounded corners",
              presentation: "switch",
              read: () => state().style.round === true,
              change: (round) => setStyle({ round: round ? true : undefined }),
            },
          ],
        },
        ...(["start", "end"] as const).map((end): Control => ({
          kind: "shape-style-choices",
          id: `head-${end}`,
          label: `Arrow ${end}`,
          choices: [
            {
              id: "none",
              label: `No head at the ${end}`,
              graphic: { kind: "head", end, value: "none" },
            },
            {
              id: "open",
              label: `Open head at the ${end}`,
              graphic: { kind: "head", end, value: "open" },
            },
            {
              id: "filled",
              label: `Filled head at the ${end}`,
              graphic: { kind: "head", end, value: "filled" },
            },
          ],
          read: () => ({
            selected: (state().style.heads ?? { end: "open" })[end] ?? "none",
            color: state().color,
          }),
          change: (value) => {
            if (value !== "none" && value !== "open" && value !== "filled")
              throw new Error("Unknown arrowhead");
            setHead(end, value);
          },
        })),
      ],
    },
  ];
}

export function shapePresetGesture(job: ShapePresetJob): void {
  if (!job.current) return;
  if (job.phase === "down") job.start();
  else if (job.phase === "move") job.move();
  else job.finish();
}

export function selectedShapeActions(state: EditingState): readonly EditingAction[] {
  if (state.kind !== "shape-style") return [];
  const actions: EditingAction[] = [];
  const row = (
    operation: ShapeStyleOperation,
    icon: string,
    label: string,
    segment: string,
    checked: boolean,
  ): void => {
    actions.push({ id: operation, operation, icon, label, group: "style", segment, checked });
  };
  if (state.fillable) {
    row("fill-none", "square", "No fill", "Fill", state.fill === "none");
    row("fill-soft", "droplet", "Soft fill", "Fill", state.fill === "soft");
    row("fill-solid", "paint-bucket", "Solid fill", "Fill", state.fill === "solid");
  }
  row("line-solid", "minus", "Solid line", "Line", state.dash === null);
  row("line-dash", "square-dashed", "Dashed line", "Line", state.dash === "dash");
  row("line-dot", "ellipsis", "Dotted line", "Line", state.dash === "dot");
  if (state.roundable) {
    row("corners-square", "square", "Square corners", "Corners", !state.rounded);
    row("corners", "square-round-corner", "Rounded corners", "Corners", state.rounded);
  }
  if (state.headed) {
    row("head-start", "arrow-left", "Arrow at start", "Arrows", state.headStart);
    row("head-end", "arrow-right", "Arrow at end", "Arrows", state.headEnd);
    row("head-filled", "triangle", "Filled arrowheads", "Arrows", state.headFilled);
  }
  return actions;
}

/** Shape and table menus; geometry and document edits remain host-owned. */
export function shapePlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Shape preferences are unavailable");
        return [
          {
            kind: "toggle",
            id: "auto-shape",
            label: "Recognize pen shapes",
            read: () => preferences.get("penAutoShape"),
            change: (value) => preferences.set("penAutoShape", value),
          },
          { kind: "note", id: "auto-shape-help", text: "Snap held pen strokes to shapes." },
          {
            kind: "select",
            id: "fill",
            label: "Fill",
            choices: [
              { id: "none", label: "None" },
              { id: "soft", label: "Soft" },
              { id: "solid", label: "Solid" },
            ],
            read: () => preferences.get("shapeStyle").fill ?? "none",
            change: (value) => {
              if (value !== "none" && value !== "soft" && value !== "solid")
                throw new Error("Invalid fill");
              return preferences.set("shapeStyle", {
                ...preferences.get("shapeStyle"),
                fill: value === "none" ? undefined : value,
              });
            },
          },
          {
            kind: "select",
            id: "outline",
            label: "Outline",
            choices: [
              { id: "solid", label: "Solid" },
              { id: "dash", label: "Dashed" },
              { id: "dot", label: "Dotted" },
            ],
            read: () => preferences.get("shapeStyle").dash ?? "solid",
            change: (value) => {
              if (value !== "solid" && value !== "dash" && value !== "dot")
                throw new Error("Invalid outline");
              return preferences.set("shapeStyle", {
                ...preferences.get("shapeStyle"),
                dash: value === "solid" ? undefined : value,
              });
            },
          },
          {
            kind: "toggle",
            id: "round",
            label: "Rounded corners",
            read: () => preferences.get("shapeStyle").round === true,
            change: (round) =>
              preferences.set("shapeStyle", { ...preferences.get("shapeStyle"), round }),
          },
        ];
      },
    },
    manifest: {
      id: "shape",
      name: "Shapes",
      category: "Drawing",
      icon: "shapes",
      version: "1.0.0",
      api: "^0.2.2",
      capabilities: ["nativeTools", "shape", "ui", "preferences"],
    },
    create: () => ({
      activate: (context) => {
        const shape = context.service("shape");
        const tools = context.service("nativeTools");
        const ui = context.service("ui");
        ui.editingActions({
          id: "shape/selected-style",
          kind: "shape-style",
          actions: selectedShapeActions,
        });
        context.onView((view) => {
          tools.own(view, "shape");
          shape.registerPreset(view, shapePresetGesture);
        });
        ui.toolbar({
          id: "shape/button",
          legacyToolbarId: "shape",
          label: "Shapes (S)",
          optionsTitle: "Shape tools",
          icon: "shapes",
          hideInPractice: true,
          action: {
            selectable: {
              active: (view) => tools.active(view, "shape"),
              activate: (view) => tools.select(view, "shape"),
              options: (view) => shapeOptions(shape, view),
            },
          },
        });
      },
    }),
  };
}
