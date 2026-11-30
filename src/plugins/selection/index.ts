import type {
  EditingAction,
  EditingState,
  PluginDefinition,
  SelectionFinishJob,
  SelectionCollectJob,
  SelectionEditJob,
  SelectionTransformJob,
  SelectionCommitJob,
  SelectionCopyJob,
  SelectionPasteJob,
  SelectionGestureJob,
  SelectionMode,
  SelectionMoveJob,
  SelectionStartContext,
  SelectionStartDecision,
  SelectionTapJob,
} from "../../sdk";
import { pastePlacement } from "../../sdk";

const MODES: readonly SelectionMode[] = ["rect", "freehand", "lines", "single"];

export function selectionActions(state: EditingState): readonly EditingAction[] {
  if (state.kind !== "selection") return [];
  const edit: EditingAction[] = [
    {
      id: "lock-ink",
      operation: "lock",
      icon: state.inkLocked ? "lock-open" : "lock",
      label: state.inkLocked ? "Unlock ink" : "Lock ink",
      group: "edit",
      enabled: state.hasInk,
    },
    {
      id: "cut",
      operation: "cut",
      icon: "scissors",
      label: "Cut",
      group: "edit",
      bar: true,
      menu: "tile",
    },
    {
      id: "copy",
      operation: "copy",
      icon: "copy",
      label: "Copy",
      group: "edit",
      menu: "tile",
    },
    {
      id: "duplicate",
      operation: "duplicate",
      icon: "copy-plus",
      label: "Duplicate",
      group: "edit",
      bar: true,
      menu: "tile",
    },
    {
      id: "paste",
      operation: "paste",
      icon: "clipboard-paste",
      label: "Paste",
      group: "edit",
      enabled: state.canPaste,
      menu: "tile",
    },
  ];
  if (state.showShrink)
    edit.push({
      id: "shrink-selection",
      operation: "shrink-selection",
      icon: "rows-3",
      label: "Shrink selection",
      group: "edit",
      bar: true,
      enabled: state.canShrink,
    });
  edit.push({
    id: "delete",
    operation: "delete",
    icon: "trash-2",
    label: "Delete",
    group: "edit",
    menuGroup: "delete",
    bar: true,
    destructive: true,
  });
  return edit;
}

export function selectionGesture(job: SelectionGestureJob): void {
  if (!job.current) return;
  if (job.phase === "down") job.start();
  else if (job.phase === "move") job.move();
  else job.finish();
}

export function finishSelection(job: SelectionFinishJob): void {
  if (!job.current || job.held) return;
  if (job.mode === "single") job.tap("end");
  else if (job.hasSpace) job.insertSpace();
  else if (!job.hasPolygon || job.small) job.tap("start");
  else if (job.protection) job.protect();
  else if (job.smartClip) job.clip();
  else if (job.mode === "lines") job.lines();
  else job.region();
}

export function startSelection(context: SelectionStartContext): SelectionStartDecision {
  if (context.forcedRectangle) return { mode: "rect", useSpace: false, warnNoLines: false };
  if (context.requested !== "lines")
    return { mode: context.requested, useSpace: false, warnNoLines: false };
  return {
    mode: context.hasSpaceTarget || context.hasLine ? "lines" : "rect",
    useSpace: context.hasSpaceTarget,
    warnNoLines: !context.hasLines,
  };
}

export function moveSelection(job: SelectionMoveJob): void {
  if (!job.current || job.held) return;
  if (job.moved) job.stopPress();
  if (job.mode === "freehand") job.addPoints();
  job.updatePoint();
  if (!job.current || job.mode === "single") return;
  if (job.hasSpace) job.dragSpace();
  else if (job.smartClip) job.previewClip();
  else job.previewLasso();
}

export function tapSelection(job: SelectionTapJob): void {
  if (!job.current || job.parkedText() || !job.current || job.heldText()) return;
  if (!job.current || !job.prepare()) return;
  if (!job.current || job.text() || !job.current || job.stroke()) return;
  if (!job.current || job.graph() || !job.current || job.table()) return;
  if (job.current) job.image();
}

export function collectSelection(job: SelectionCollectJob): void {
  if (!job.current) return;
  const filter = job.filter;
  if (filter.handwriting || filter.shapes || filter.arrows) job.collect("strokes");
  if (job.current && filter.images) job.collect("images");
  if (job.current && filter.textBoxes) job.collect("textBoxes");
  if (job.current && filter.tables) job.collect("tables");
  if (job.current && filter.graphs) job.collect("graphs");
  if (job.current) job.finish();
}

export function editSelection(job: SelectionEditJob): void {
  if (!job.current) return;
  if (job.action === "cut" && !job.copy()) return;
  if (job.current && job.remove() && job.current) job.taken();
}

export function transformSelection(job: SelectionTransformJob): void {
  if (!job.current) return;
  if (job.kind === "rotate") job.rotate();
  else if (job.kind === "scale") job.scale();
  else job.translate();
  if (!job.current) return;
  if (!job.lifted) job.lift();
  if (job.current) job.paint();
}

export function commitSelection(job: SelectionCommitJob): void {
  if (!job.current || !job.commit || !job.changed || !job.pageExists) return;
  if (job.kind === "rotate") job.rotate();
  else if (job.kind === "scale") job.scale();
  else job.translate();
}

export function copySelection(job: SelectionCopyJob): boolean {
  for (const kind of ["strokes", "images", "textBoxes", "tables", "graphs"] as const) {
    if (!job.current) return false;
    job.collect(kind);
  }
  return job.current && job.finish();
}

export function pasteSelection(job: SelectionPasteJob): boolean {
  if (!job.current) return false;
  const { dx, dy } = pastePlacement(job);
  return job.current && job.place(dx, dy);
}

/** Selection options; hit testing, transforms and undo remain host-owned. */
export function selectionPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Selection preferences are unavailable");
        const filters = [
          "handwriting",
          "images",
          "shapes",
          "arrows",
          "textBoxes",
          "tables",
          "graphs",
        ] as const;
        return [
          {
            kind: "select",
            id: "method",
            label: "Selection method",
            hint: "Lasso is one of the selection methods.",
            choices: [
              { id: "freehand", label: "Lasso" },
              { id: "rect", label: "Rectangle" },
              { id: "lines", label: "Ruled lines" },
              { id: "single", label: "Single element" },
            ],
            read: () => preferences.get("lassoMode"),
            change: (value) => {
              const mode = MODES.find((mode) => mode === value);
              if (!mode) throw new Error("Invalid selection method");
              return preferences.set("lassoMode", mode);
            },
          },
          ...filters.map((key) => ({
            kind: "toggle" as const,
            id: key,
            label: `Include ${key === "textBoxes" ? "text boxes" : key}`,
            read: () => preferences.get("lassoFilter")[key],
            change: (enabled: boolean) =>
              preferences.set("lassoFilter", { ...preferences.get("lassoFilter"), [key]: enabled }),
          })),
        ];
      },
    },
    manifest: {
      id: "selection",
      name: "Selection",
      category: "Drawing",
      icon: "mouse-pointer-2",
      version: "1.0.0",
      api: "^0.2.1",
      capabilities: ["nativeTools", "selection", "ui", "preferences"],
    },
    create: () => ({
      activate: (context) => {
        const selection = context.service("selection");
        const tools = context.service("nativeTools");
        const ui = context.service("ui");
        ui.editingActions({
          id: "selection/actions",
          kind: "selection",
          actions: selectionActions,
        });
        context.onView((view) => {
          tools.own(view, "select");
          selection.registerGesture(view, {
            gesture: selectionGesture,
            finish: finishSelection,
            start: startSelection,
            move: moveSelection,
            tap: tapSelection,
            collect: collectSelection,
            edit: editSelection,
            transform: transformSelection,
            commit: commitSelection,
            copy: copySelection,
            paste: pasteSelection,
          });
        });
        ui.toolbar({
          id: "selection/button",
          legacyToolbarId: "select",
          label: "Select (V)",
          optionsTitle: "Lasso tool",
          icon: "lasso",
          hideInPractice: true,
          action: {
            selectable: {
              active: (view) => tools.active(view, "select"),
              activate: (view) => tools.select(view, "select"),
              options: (view) => [
                {
                  kind: "choice-cards",
                  id: "mode",
                  label: "Lasso type",
                  showLabels: true,
                  choices: [
                    { id: "rect", label: "Rectangular", graphic: "selection-rect" },
                    { id: "freehand", label: "Freehand", graphic: "selection-freehand" },
                    { id: "lines", label: "By line", graphic: "selection-lines" },
                    { id: "single", label: "Select", graphic: "selection-single" },
                  ],
                  read: () => selection.mode(view),
                  change: (value) => {
                    const mode = MODES.find((candidate) => candidate === value);
                    if (!mode) throw new Error(`Unknown selection mode "${value}"`);
                    selection.setMode(view, mode);
                  },
                },
              ],
            },
          },
        });
      },
    }),
  };
}
