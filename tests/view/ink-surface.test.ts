/**
 * `src/view/ink-surface.ts` — characterisation of the parts of the surface
 * that can run without a DOM: the keyboard shortcuts, the pointer lines of
 * the diagnostics HUD, stroke ids and the per-page stroke index behind the
 * eraser, and the wait for a pane that has no size yet.
 *
 * There is no DOM in this suite, so each test builds a surface from the
 * class's prototype and gives it only the state the code under test reads;
 * collaborators it would call (undo, the action bar, the scroller…) are
 * recorders. The adapters at the top of each section are the only place
 * that knows how the surface keeps that state.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import type { PointerDebugRecord } from "../../src/input/pointer-controller";
import { type InkRun, type InkTracer, inkRuns, penOptions } from "../../src/ink/freehand";
import { StrokeBuilder } from "../../src/ink/stroke-builder";
import { History } from "../../src/model/history";
import { InkClipboard } from "../../src/model/clipboard";
import { makeTable } from "../../src/model/table";
import { type InkDocument, type Page, type Stroke, blankPage } from "../../src/model/document";
import { IdSequence, highestIdNumber, strokeIdsOf } from "../../src/view/id-sequence";
import { PointerHud } from "../../src/view/pointer-hud";
import { StrokeIndex } from "../../src/view/stroke-index";
import { SizeWait } from "../../src/view/surface-size";
import { type SelectionAction, menuLayout } from "../../src/view/selection-bar-model";
import { clearStoredSmartClip, storeSmartClip } from "../../src/view/app-smart-clip";
import * as pasteChoice from "../../src/view/paste-choice";
import * as systemClipboard from "../../src/view/system-clipboard";
import { inkFrom, rectangle } from "../ink/ink-synth";
import { eraseDab, eraseGesture } from "../../src/plugins/eraser";
import { annotationActions } from "../../src/plugins/annotations";
import { shapePresetGesture } from "../../src/plugins/shape";
import { startPen } from "../../src/plugins/pen";
import {
  rulerPointerFinish,
  rulerPointerMove,
  rulerPointerRoute,
  rulerTouch,
} from "../../src/plugins/ruler";
import {
  finishSelection,
  collectSelection,
  editSelection,
  transformSelection,
  commitSelection,
  copySelection,
  pasteSelection,
  moveSelection,
  selectionActions,
  selectionGesture,
  startSelection,
  tapSelection,
} from "../../src/plugins/selection";
import type {
  EditingOperation,
  EditingState,
  Resources,
  EraserDabJob,
  EraserGestureJob,
  SelectionGestureJob,
  SelectionFinishJob,
  SelectionMoveJob,
  SelectionTapJob,
  SelectionCollectJob,
  SelectionEditJob,
  SelectionTransformJob,
  SelectionCommitJob,
  SelectionCopyJob,
  SelectionPasteJob,
  ShapePresetJob,
  RulerMoveJob,
  RulerFinishJob,
  RulerTouchJob,
  PenStartJob,
} from "../../src/sdk";

vi.mock("obsidian", () => ({
  Notice: class {},
  Platform: {},
  setIcon: () => {},
}));

const { InkSurface } = await import("../../src/view/ink-surface");

/** The number new stroke ids count on from. */
const maxStrokeId = (doc: InkDocument): number => highestIdNumber(strokeIdsOf(doc), "s");

type State = Record<string, unknown>;

/** A surface with the class's methods and only the given state. */
function surfaceWith(state: State): State {
  return Object.assign(Object.create(InkSurface.prototype) as object, state) as State;
}

/** Run one of the surface's own methods (private ones too) on `surface`. */
function run<T = unknown>(surface: State, method: string, ...args: unknown[]): T {
  const fn = (InkSurface.prototype as unknown as Record<string, (...a: unknown[]) => T>)[method];
  return fn.apply(surface, args);
}

const actionResources: Resources = {
  signal: new AbortController().signal,
  add: (resource) => resource,
};

function contentMenu(
  state: EditingState,
  operations: Partial<Record<EditingOperation, (resources: Resources) => void>>,
): SelectionAction[] {
  const actions = state.kind === "selection" ? selectionActions(state) : annotationActions(state);
  return actions.map((action) => ({
    ...action,
    run: () => operations[action.operation]?.(actionResources),
  }));
}

afterEach(() => {
  clearStoredSmartClip();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("plugin selection transforms", () => {
  it("moves and lifts the real group preview once and expires retained jobs", () => {
    const calls: string[] = [];
    let retained!: SelectionTransformJob;
    const drag = {
      turn: null,
      scale: null,
      lifted: false,
      bounds: { minX: 10, minY: 10, maxX: 30, maxY: 30 },
      from: { x: 10, y: 10 },
      dx: 0,
      dy: 0,
    };
    const surface = surfaceWith({
      doc: {},
      groupDrag: drag,
      callbacks: {
        selectionTransform: (job: SelectionTransformJob) => {
          retained = job;
          transformSelection(job);
        },
      },
      liftSelection: () => {
        drag.lifted = true;
        calls.push("lift");
      },
      renderGroupDraft: () => calls.push("render"),
      placeDraggedTextBoxes: () => calls.push("text"),
      syncSelectionOverlay: () => calls.push("overlay"),
    });
    run(surface, "moveGroupDrag", drag, { width: 200, height: 200 }, { x: 20, y: 30 });
    expect([drag.dx, drag.dy]).toEqual([10, 20]);
    expect(calls).toEqual(["lift", "render", "text", "overlay"]);
    expect(retained.current).toBe(false);
    retained.translate();
    retained.lift();
    retained.paint();
    expect(calls).toHaveLength(4);
  });

  it("retains the real rotation and corner scaling geometry", () => {
    const turn = { centre: { x: 20, y: 20 }, from: { x: 30, y: 20 }, angle: 0 };
    const scale = { corner: "se", grab: { x: 0, y: 0 }, k: 1, min: 0.1, max: 4 };
    const drag = {
      turn,
      scale: null as typeof scale | null,
      lifted: true,
      bounds: { minX: 10, minY: 10, maxX: 30, maxY: 30 },
      from: { x: 10, y: 10 },
      dx: 0,
      dy: 0,
    };
    const surface = surfaceWith({
      doc: {},
      groupDrag: drag,
      callbacks: { selectionTransform: transformSelection },
      renderGroupDraft: vi.fn(),
      placeDraggedTextBoxes: vi.fn(),
      syncSelectionOverlay: vi.fn(),
    });
    run(surface, "moveGroupDrag", drag, { width: 200, height: 200 }, { x: 20, y: 30 });
    expect(turn.angle).toBeCloseTo(Math.PI / 2);
    drag.turn = null as unknown as typeof turn;
    drag.scale = scale;
    run(surface, "moveGroupDrag", drag, { width: 200, height: 200 }, { x: 50, y: 50 });
    expect(scale.k).toBeCloseTo(2);
  });

  it("commits a real translation as one undoable step and expires its job", () => {
    const stroke = line("s1", 0, 20, 10);
    const before = [...stroke.pts];
    const doc = documentOf(page("p1", [stroke]));
    const history = new History();
    const drag = {
      pointerId: 1,
      lifted: true,
      turn: null,
      scale: null,
      dx: 10,
      dy: 20,
      selection: {
        pageId: "p1",
        strokes: [stroke],
        images: [],
        textBoxes: [],
        tables: [],
        graphs: [],
      },
      bounds: { minX: 0, minY: 10, maxX: 20, maxY: 10 },
    };
    let retained!: SelectionCommitJob;
    const surface = surfaceWith({
      doc,
      history,
      groupDrag: drag,
      circleDrag: false,
      selectionOutline: null,
      callbacks: {
        selectionCommit: (job: SelectionCommitJob) => {
          retained = job;
          commitSelection(job);
        },
      },
      selectionFrameEl: {
        removeEventListener: vi.fn(),
        hasPointerCapture: () => false,
        setCssStyles: vi.fn(),
      },
      boxForPage: () => null,
      draggedBounds: () => null,
      strokeIndex: { refreshPages: vi.fn() },
      renderDry: vi.fn(),
      syncTextBoxes: vi.fn(),
      syncSelectionOverlay: vi.fn(),
      changed: vi.fn(),
    });
    run(surface, "endGroupDrag", true);
    expect(stroke.pts[0]).toBe(before[0] + 10);
    history.undo(doc);
    expect(stroke.pts).toEqual(before);
    history.redo(doc);
    expect(stroke.pts[0]).toBe(before[0] + 10);
    expect(retained.current).toBe(false);
    retained.translate();
    expect(stroke.pts[0]).toBe(before[0] + 10);
  });

  it("discards an unfinished group draft when its plugin stops", () => {
    const cancelGroupDrag = vi.fn();
    const surface = surfaceWith({ groupDrag: {}, cancelGroupDrag, activePage: null, lasso: null });
    run(surface, "cancelPluginSelection");
    expect(cancelGroupDrag).toHaveBeenCalledOnce();
  });
});

describe("plugin selection copying", () => {
  it("copies every category and excludes locked pictures", () => {
    const doc = documentOf(page("p1", []));
    const stroke = line("s1", 0, 20, 10);
    const group = {
      pageId: "p1",
      strokes: [stroke],
      images: [{ id: "open" }, { id: "locked", locked: true }],
      textBoxes: [],
      tables: [],
      graphs: [],
    };
    const put = vi.spyOn(InkClipboard.prototype, "put").mockImplementation(() => {});
    const syncActionBar = vi.fn();
    const surface = surfaceWith({
      doc,
      callbacks: { selectionCopy: copySelection },
      liveSelection: () => group,
      groupBounds: () => ({ minX: 0, minY: 0, maxX: 20, maxY: 20 }),
      syncActionBar,
    });
    expect(run(surface, "copySelection")).toBe(true);
    expect(put).toHaveBeenCalledWith(
      expect.objectContaining({ strokes: [stroke], images: [{ id: "open" }] }),
      expect.anything(),
    );
    expect(syncActionBar).toHaveBeenCalledOnce();
    put.mockRestore();
  });

  it("rejects incomplete or retained copy jobs", () => {
    const doc = documentOf(page("p1", []));
    let retained!: SelectionCopyJob;
    const put = vi.spyOn(InkClipboard.prototype, "put").mockImplementation(() => {});
    const surface = surfaceWith({
      doc,
      callbacks: {
        selectionCopy: (job: SelectionCopyJob) => {
          retained = job;
          job.collect("strokes");
          return job.finish();
        },
      },
    });
    const group = { pageId: "p1", strokes: [], images: [], textBoxes: [], tables: [], graphs: [] };
    expect(run(surface, "copyGroupSelection", group, { minX: 0, minY: 0, maxX: 1, maxY: 1 })).toBe(
      false,
    );
    expect(retained.current).toBe(false);
    retained.collect("images");
    expect(retained.finish()).toBe(false);
    expect(put).not.toHaveBeenCalled();
    put.mockRestore();
  });
});

describe("plugin selection editing", () => {
  it.each(["delete", "cut"] as const)("sequences %s once and expires its operations", (action) => {
    const calls: string[] = [];
    let retained!: SelectionEditJob;
    const doc = {};
    const surface = surfaceWith({
      doc,
      callbacks: {
        selectionEdit: (job: SelectionEditJob) => {
          retained = job;
          editSelection(job);
        },
      },
      copySelection: () => {
        calls.push("copy");
        return true;
      },
      removeSelection: (label: string) => {
        calls.push(label);
        return true;
      },
      selectionTakenAway: () => calls.push("taken"),
    });
    run(surface, "routeSelectionEdit", action);
    expect(calls).toEqual(
      action === "cut" ? ["copy", "Cut", "taken"] : ["Delete selection", "taken"],
    );
    expect(retained.current).toBe(false);
    expect(retained.copy()).toBe(false);
    expect(retained.remove()).toBe(false);
    retained.taken();
    expect(calls).toHaveLength(action === "cut" ? 3 : 2);
  });

  it.each(["delete", "cut"] as const)(
    "undoes and redoes a real %s as one history step",
    (action) => {
      const selected = line("s1", 0, 20, 10);
      const other = line("s2", 0, 20, 30);
      const doc = documentOf(page("p1", [selected, other]));
      const history = new History();
      const selection = {
        pageId: "p1",
        strokes: [selected],
        images: [],
        textBoxes: [],
        tables: [],
        graphs: [],
      };
      const surface = surfaceWith({
        doc,
        history,
        callbacks: { selectionEdit: editSelection },
        liveSelection: () => selection,
        boxForPage: () => null,
        groupBounds: () => null,
        clearSelection: vi.fn(),
        copySelection: () => true,
        selectionTakenAway: vi.fn(),
        strokeIndex: { refreshPages: vi.fn() },
        renderDry: vi.fn(),
        syncTextBoxes: vi.fn(),
        changed: vi.fn(),
      });
      run(surface, "routeSelectionEdit", action);
      expect(doc.pages[0].strokes).toEqual([other]);
      history.undo(doc);
      expect(doc.pages[0].strokes).toEqual([selected, other]);
      history.redo(doc);
      expect(doc.pages[0].strokes).toEqual([other]);
    },
  );

  it("copies and cuts a group through both plugin jobs as one history step", () => {
    const stroke = line("s1", 0, 20, 10);
    const doc = documentOf(page("p1", [stroke]));
    const history = new History();
    const selection = {
      pageId: "p1",
      strokes: [stroke],
      images: [],
      textBoxes: [],
      tables: [],
      graphs: [],
    };
    const put = vi.spyOn(InkClipboard.prototype, "put").mockImplementation(() => {});
    const surface = surfaceWith({
      doc,
      history,
      callbacks: { selectionEdit: editSelection, selectionCopy: copySelection },
      liveSelection: () => selection,
      boxForPage: () => null,
      groupBounds: () => ({ minX: 0, minY: 0, maxX: 20, maxY: 20 }),
      clearSelection: vi.fn(),
      syncActionBar: vi.fn(),
      selectionTakenAway: vi.fn(),
      strokeIndex: { refreshPages: vi.fn() },
      renderDry: vi.fn(),
      syncTextBoxes: vi.fn(),
      changed: vi.fn(),
    });
    run(surface, "cutSelection");
    expect(put).toHaveBeenCalledOnce();
    expect(doc.pages[0].strokes).toEqual([]);
    history.undo(doc);
    expect(doc.pages[0].strokes).toEqual([stroke]);
    history.redo(doc);
    expect(doc.pages[0].strokes).toEqual([]);
    put.mockRestore();
  });

  it("does not send a locked delete to the plugin", () => {
    const selectionEdit = vi.fn();
    const surface = surfaceWith({ callbacks: { isLocked: () => true, selectionEdit } });
    run(surface, "deleteSelection");
    expect(selectionEdit).not.toHaveBeenCalled();
  });

  it("does not remove selection when a cut could not be copied", () => {
    const removeSelection = vi.fn();
    const surface = surfaceWith({
      doc: {},
      callbacks: { selectionEdit: editSelection },
      copySelection: () => false,
      removeSelection,
    });
    run(surface, "routeSelectionEdit", "cut");
    expect(removeSelection).not.toHaveBeenCalled();
  });
});

describe("plugin pen start", () => {
  it.each(["pen", "highlighter"] as const)("starts and rejoins %s ink once", (tool) => {
    const box = { index: 0 };
    const builder = { add: vi.fn() };
    const resumeLifted = vi.fn(() => builder);
    const drawWet = vi.fn();
    let retained!: PenStartJob;
    const surface = surfaceWith({
      doc: { pages: [blankPage("p1")] },
      editRevision: 0,
      activePage: box,
      toolState: { tool },
      callbacks: {
        penStart: (job: PenStartJob) => {
          retained = job;
          startPen(job);
        },
      },
      startTextMark: () => false,
      resumeLifted,
      builderOpts: () => ({}),
      restartHold: vi.fn(),
      watchCircleHold: vi.fn(),
      renderer: { clearWet: vi.fn() },
      drawWet,
    });
    run(surface, "inkDown", box, { x: 10, y: 20 }, { pointerType: "pen" });
    expect(resumeLifted).toHaveBeenCalledOnce();
    expect(builder.add).toHaveBeenCalledExactlyOnceWith({ x: 10, y: 20, pointerType: "pen" });
    expect(drawWet).toHaveBeenCalledOnce();
    expect(retained.current).toBe(false);
    retained.beginInk();
    expect(resumeLifted).toHaveBeenCalledOnce();
  });

  it("rejects out-of-order and stale pen starts", () => {
    const box = { index: 0 };
    const resumeLifted = vi.fn();
    const surface = surfaceWith({
      doc: { pages: [blankPage("p1")] },
      editRevision: 0,
      activePage: box,
      toolState: { tool: "pen" },
      discardStalePen: vi.fn(),
      callbacks: {
        penStart: (job: PenStartJob) => {
          job.beginInk();
          expect(job.textMark()).toBe(false);
          surface.doc = {};
          job.beginInk();
        },
      },
      startTextMark: () => false,
      resumeLifted,
    });
    run(surface, "inkDown", box, { x: 10, y: 20 }, {});
    expect(resumeLifted).not.toHaveBeenCalled();
  });

  it.each(["pen", "highlighter"] as const)(
    "finishes an active %s stroke when its plugin stops",
    (tool) => {
      const cancelPointer = vi.fn();
      const surface = surfaceWith({
        activePage: {},
        toolState: { tool },
        pressTool: null,
        builder: {},
        textMark: null,
        circleDrag: false,
        cancelPointer,
      });
      run(surface, "finishPluginPen");
      expect(cancelPointer).toHaveBeenCalledOnce();
      surface.builder = null;
      run(surface, "finishPluginPen");
      expect(cancelPointer).toHaveBeenCalledOnce();
    },
  );

  it("does not cancel a different tool when the pen plugin stops", () => {
    const cancelPointer = vi.fn();
    const surface = surfaceWith({
      activePage: {},
      toolState: { tool: "shape" },
      pressTool: null,
      builder: {},
      cancelPointer,
    });
    run(surface, "finishPluginPen");
    expect(cancelPointer).not.toHaveBeenCalled();
  });

  it("keeps a highlighter text mark instead of starting ink", () => {
    const box = { index: 0 };
    const resumeLifted = vi.fn();
    const surface = surfaceWith({
      doc: { pages: [blankPage("p1")] },
      editRevision: 0,
      activePage: box,
      toolState: { tool: "highlighter" },
      callbacks: { penStart: startPen },
      startTextMark: () => true,
      resumeLifted,
    });
    run(surface, "inkDown", box, { x: 10, y: 20 }, {});
    expect(resumeLifted).not.toHaveBeenCalled();
  });
});

describe("plugin eraser routing", () => {
  it("sequences gesture phases and expires retained operations", () => {
    const calls: string[] = [];
    let retained!: EraserGestureJob;
    const surface = surfaceWith({
      callbacks: {
        eraserGesture: (job: EraserGestureJob) => {
          retained = job;
          eraseGesture(job);
        },
      },
      eraseReset: () => calls.push("reset"),
      renderDry: () => calls.push("paint"),
      eraseCommit: () => calls.push("commit"),
      activePage: {},
    });
    run(surface, "routeEraserGesture", "down", () => {
      calls.push("dab");
      return true;
    });
    run(surface, "routeEraserGesture", "move", () => {
      calls.push("dab");
      return false;
    });
    run(surface, "routeEraserGesture", "up");
    expect(calls).toEqual(["reset", "dab", "paint", "dab", "commit"]);
    expect(retained.current).toBe(false);
    retained.commit();
    expect(calls).toHaveLength(5);
    run(surface, "routeEraserGesture", "cancel");
    expect(calls.slice(-2)).toEqual(["reset", "paint"]);
    expect(surface.activePage).toBeNull();
  });

  it.each([
    ["standard", false, "standard"],
    ["stroke", false, "stroke"],
    ["ruled", false, "standard"],
    ["ruled", true, "ruled"],
  ] as const)("routes %s with lined=%s to %s", (mode, lined, expected) => {
    let retained!: EraserDabJob;
    const sweep = vi.fn((..._args: unknown[]) => true);
    const surface = surfaceWith({
      toolState: { eraserMode: mode },
      callbacks: {
        eraserDab: (job: EraserDabJob) => {
          retained = job;
          return eraseDab(job);
        },
      },
      eraseLast: null,
      eraseRuled: null,
      pageAt: () => ({}),
      showEraserCursor: () => {},
      eraserSize: () => 20,
      startRuledErase: () => {
        if (lined) surface.eraseRuled = {};
      },
      sweepEraser: sweep,
    });
    expect(run(surface, "eraseAt", { index: 0 }, { x: 1, y: 1 })).toBe(true);
    expect(sweep.mock.calls[0][4]).toBe(expected);
    expect(retained.current).toBe(false);
    expect(retained.sweep(expected)).toBe(false);
    expect(sweep).toHaveBeenCalledOnce();
  });
});

describe("plugin shape preset routing", () => {
  it.each([
    ["rect", "replacement", "inkUp"],
    ["table", "replacement", "inkCancel"],
    ["rect", "host revision", "inkCancel"],
    ["table", "host revision", "inkUp"],
    ["rect", "plugin shutdown", "inkUp"],
    ["table", "plugin shutdown", "inkCancel"],
  ] as const)("discards a %s draft after a %s when %s arrives", (mode, change, finish) => {
    const w = ink(twoPages());
    const box = boxOf(w.doc, 0);
    const replacement = twoPages();
    const discardStroke = vi.fn();
    let revision = 1;
    Object.assign(w.surface, {
      callbacks: {
        ...(w.surface.callbacks as object),
        shapePreset: shapePresetGesture,
        editRevision: () => revision,
      },
      toolState: { tool: "shape", shapeMode: mode },
      activePage: box,
      shapeDrag: null,
      textMark: null,
      pointerInput: { discardStroke },
      endExplore: vi.fn(),
      textBoxIds: new IdSequence("t"),
      dropSelection: vi.fn(),
      eraseReset: vi.fn(),
      layout: vi.fn(),
      flashChrome: vi.fn(),
      markDrawing: vi.fn(),
      wetFrame: 0,
      showShapeDraft: () => {},
      atFitZoom: () => 1,
      strokeColor: () => "#000000",
      strokeSize: () => 2,
      styleShape: (stroke: Stroke) => stroke,
    });
    run(w.surface, "inkDown", box, { x: 10, y: 10 }, {});
    run(w.surface, "inkMove", box, [{ x: 200, y: 150 }]);
    expect(w.surface.shapeDrag).not.toBeNull();
    if (change === "replacement") run(w.surface, "setDocument", replacement);
    else if (change === "plugin shutdown") run(w.surface, "cancelPluginShape");
    else revision++;
    run(w.surface, finish, box, {});

    expect(discardStroke).toHaveBeenCalledOnce();
    expect(w.surface.shapeDrag).toBeNull();
    expect(w.surface.activePage).toBeNull();
    expect(w.history.canUndo()).toBe(false);
    expect(w.doc.pages[0].strokes).toHaveLength(3);
    expect(replacement.pages[0].strokes).toHaveLength(3);
    expect(w.doc.pages[0].tables ?? []).toHaveLength(0);
    expect(replacement.pages[0].tables ?? []).toHaveLength(0);
  });

  it.each(["inkUp", "inkCancel"])(
    "commits a real rectangle on %s and preserves undo and redo",
    (finish) => {
      const w = ink(twoPages());
      const box = boxOf(w.doc, 0);
      const penGesturePolicy = vi.fn(() => false);
      Object.assign(w.surface, {
        callbacks: {
          ...(w.surface.callbacks as object),
          shapePreset: shapePresetGesture,
          penGesturePolicy,
        },
        toolState: { tool: "shape", shapeMode: "rect" },
        shapeDrag: null,
        textMark: null,
        activePage: box,
        showShapeDraft: () => {},
        atFitZoom: () => 1,
        strokeColor: () => "#000000",
        strokeSize: () => 2,
        styleShape: (stroke: Stroke) => stroke,
      });
      run(w.surface, "inkDown", box, { x: 10, y: 10 }, {});
      run(w.surface, "inkMove", box, [{ x: 50, y: 40 }]);
      run(w.surface, finish, box, {});
      expect(w.doc.pages[0].strokes).toHaveLength(4);
      expect(w.doc.pages[0].strokes.at(-1)?.shape).toBe("rect");
      w.undo();
      expect(w.doc.pages[0].strokes).toHaveLength(3);
      w.history.redo(w.doc);
      expect(w.doc.pages[0].strokes.at(-1)?.shape).toBe("rect");
      expect(penGesturePolicy).not.toHaveBeenCalled();
    },
  );

  it("commits a table preset through the plugin and preserves undo", () => {
    const w = ink(twoPages());
    const box = boxOf(w.doc, 0);
    Object.assign(w.surface, {
      callbacks: { ...(w.surface.callbacks as object), shapePreset: shapePresetGesture },
      toolState: {
        tool: "shape",
        shapeMode: "table",
        tableSize: { rows: 2, cols: 3 },
        tableHeader: true,
      },
      shapeDrag: null,
      textMark: null,
      activePage: box,
      showShapeDraft: () => {},
      atFitZoom: () => 1,
      tableStyle: () => ({ color: "#000000" }),
    });
    run(w.surface, "inkDown", box, { x: 10, y: 10 }, {});
    run(w.surface, "inkMove", box, [{ x: 200, y: 150 }]);
    run(w.surface, "inkUp", box, {});
    expect(w.doc.pages[0].tables).toHaveLength(1);
    const table = w.doc.pages[0].tables?.[0];
    expect(table?.rows).toHaveLength(2);
    expect(table?.cols).toHaveLength(3);
    expect(table?.header).toBe(true);
    w.undo();
    expect(w.doc.pages[0].tables ?? []).toHaveLength(0);
  });

  it.each(["up", "cancel"] as const)(
    "routes a preset drag and %s through the plugin",
    (finishPhase) => {
      const finish = vi.fn();
      const show = vi.fn();
      const doc = twoPages();
      const box = { index: 0, x: 0, y: 0, width: 100, height: 100 };
      const surface = surfaceWith({
        doc,
        activePage: box,
        editRevision: 0,
        callbacks: { shapePreset: shapePresetGesture },
        toolState: { tool: "shape", shapeMode: "rect" },
        shapeDrag: null,
        textMark: null,
        showShapeDraft: show,
        atFitZoom: () => 2,
        finishShapeDrag: finish,
      });
      run(surface, "inkDown", box, { x: 10, y: 10 }, {});
      expect(surface.shapeDrag).toMatchObject({ preset: "rect", origin: { x: 10, y: 10 } });
      run(surface, "inkMove", box, [{ x: 30, y: 40 }]);
      expect(surface.shapeDrag).toMatchObject({ to: { x: 30, y: 40 }, moved: true });
      expect(show).toHaveBeenCalledTimes(2);
      run(surface, finishPhase === "up" ? "inkUp" : "inkCancel", box, {});
      expect(finish).toHaveBeenCalledExactlyOnceWith(box);
    },
  );

  it("sequences preset phases and expires retained operations", () => {
    const calls: string[] = [];
    let retained!: ShapePresetJob;
    const surface = surfaceWith({
      callbacks: {
        shapePreset: (job: ShapePresetJob) => {
          retained = job;
          shapePresetGesture(job);
        },
      },
    });
    for (const phase of ["down", "move", "up", "cancel"] as const) {
      run(surface, "routeShapePreset", phase, "rect", () => calls.push(phase));
    }
    expect(calls).toEqual(["down", "move", "up", "cancel"]);
    expect(retained.current).toBe(false);
    retained.finish();
    expect(calls).toHaveLength(4);
  });

  it("discards an unfinished preset when the shape plugin stops", () => {
    const clearWet = vi.fn();
    const surface = surfaceWith({
      shapeDrag: { preset: "rect" },
      activePage: {},
      toolState: { tool: "shape" },
      pressTool: null,
      renderer: { clearWet },
    });
    run(surface, "cancelPluginShape");
    expect(surface.shapeDrag).toBeNull();
    expect(surface.activePage).toBeNull();
    expect(clearWet).toHaveBeenCalledOnce();
  });
});

describe("plugin selection gesture routing", () => {
  it("collects enclosed ink and unlocked pictures through host geometry", async () => {
    const { polygonOf } = await import("../../src/canvas/lasso");
    const inside = line("s1", 20, 80, 30);
    const outside = line("s2", 120, 180, 30);
    const target = page("p1", [inside, outside]);
    const unlocked = { id: "i1", path: "a.png", x: 20, y: 20, w: 10, h: 10 };
    const locked = { id: "i2", path: "b.png", x: 30, y: 30, w: 10, h: 10, locked: true };
    target.images = [unlocked, locked];
    const select = vi.fn();
    const surface = surfaceWith({
      callbacks: { selectionCollect: collectSelection },
      doc: documentOf(target),
      toolState: { lassoFilter: { textBoxes: false, tables: false, graphs: false } },
      pageAt: () => target,
      strokeIndex: { within: () => new Set(["s1", "s2"]) },
      select,
    });
    const polygon = polygonOf([0, 0, 100, 0, 100, 100, 0, 100]);
    expect(polygon).not.toBeNull();
    run(surface, "selectInside", { index: 0 }, polygon);
    expect(select).toHaveBeenCalledExactlyOnceWith("p1", {
      strokes: [inside],
      images: [unlocked],
      textBoxes: [],
      tables: [],
      graphs: [],
    });
  });

  it("expires retained selection collection jobs", () => {
    let retained!: SelectionCollectJob;
    const target = page("p1", []);
    const collectStrokes = vi.fn(() => []);
    const select = vi.fn();
    const surface = surfaceWith({
      callbacks: {
        selectionCollect: (job: SelectionCollectJob) => {
          retained = job;
        },
      },
      doc: documentOf(target),
      pageAt: () => target,
      select,
    });
    const filter = {
      handwriting: true,
      shapes: false,
      arrows: false,
      images: false,
      textBoxes: false,
      tables: false,
      graphs: false,
    };
    run(surface, "collectSelection", { index: 0 }, target, filter, {
      strokes: collectStrokes,
      images: () => [],
      textBoxes: () => [],
      tables: () => [],
      graphs: () => [],
    });
    expect(retained.current).toBe(false);
    retained.collect("strokes");
    retained.finish();
    expect(collectStrokes).not.toHaveBeenCalled();
    expect(select).not.toHaveBeenCalled();
  });

  it("rejects disabled or incomplete selection collection before committing", () => {
    const target = page("p1", []);
    const select = vi.fn();
    const collectImages = vi.fn(() => []);
    const collectStrokes = vi.fn(() => []);
    const surface = surfaceWith({
      callbacks: {
        selectionCollect: (job: SelectionCollectJob) => {
          job.collect("images");
          job.finish();
          expect(select).not.toHaveBeenCalled();
          job.collect("strokes");
          job.finish();
          job.finish();
        },
      },
      doc: documentOf(target),
      pageAt: () => target,
      select,
    });
    const filter = {
      handwriting: true,
      shapes: false,
      arrows: false,
      images: false,
      textBoxes: false,
      tables: false,
      graphs: false,
    };
    run(surface, "collectSelection", { index: 0 }, target, filter, {
      strokes: collectStrokes,
      images: collectImages,
      textBoxes: () => [],
      tables: () => [],
      graphs: () => [],
    });
    expect(collectImages).not.toHaveBeenCalled();
    expect(collectStrokes).toHaveBeenCalledOnce();
    expect(select).toHaveBeenCalledOnce();
  });

  it("keeps ink inside a tapped table selected with the table", () => {
    const stroke = line("s1", 20, 80, 30);
    const target = page("p1", [stroke]);
    const table = makeTable({
      id: "g1",
      x: 10,
      y: 10,
      w: 100,
      h: 80,
      rows: 2,
      cols: 2,
      color: "#000000",
      textColor: "#000000",
      header: false,
    });
    target.tables = [table];
    const select = vi.fn();
    const surface = surfaceWith({
      callbacks: { selectionTap: tapSelection },
      doc: documentOf(target),
      toolState: { tool: "select" },
      baseScale: 1,
      userZoom: 1,
      pageAt: () => target,
      clearSelection: () => {},
      deselectImage: () => {},
      tapParkedText: () => false,
      tapWithHeldText: () => false,
      strokeAt: () => null,
      tableAt: () => ({ table }),
      tableFrameOf: () => ({ x: 10, y: 10, w: 100, h: 80 }),
      strokeIndex: { within: () => new Set(["s1"]) },
      select,
    });
    run(surface, "tapSelect", { index: 0 }, { x: 50, y: 30 }, 4);
    expect(select).toHaveBeenCalledExactlyOnceWith("p1", {
      strokes: [stroke],
      images: [],
      textBoxes: [],
      tables: [table],
    });
  });

  it("selects ink before lower objects through the host hit tests", () => {
    const stroke = line("s1", 10, 90, 10);
    const target = page("p1", [stroke]);
    const select = vi.fn();
    const surface = surfaceWith({
      callbacks: { selectionTap: tapSelection },
      doc: documentOf(target),
      toolState: { tool: "select" },
      baseScale: 1,
      userZoom: 1,
      pageAt: () => target,
      clearSelection: () => {},
      deselectImage: () => {},
      tapParkedText: () => false,
      tapWithHeldText: () => false,
      strokeAt: () => stroke,
      select,
    });
    run(surface, "tapSelect", { index: 0 }, { x: 50, y: 10 }, 4);
    expect(select).toHaveBeenCalledExactlyOnceWith("p1", {
      strokes: [stroke],
      images: [],
      textBoxes: [],
    });
  });

  it("expires retained tap operations after the handler returns", () => {
    let retained!: SelectionTapJob;
    const target = page("p1", []);
    const select = vi.fn();
    const surface = surfaceWith({
      callbacks: {
        selectionTap: (job: SelectionTapJob) => {
          retained = job;
          job.prepare();
        },
      },
      doc: documentOf(target),
      toolState: { tool: "select" },
      baseScale: 1,
      userZoom: 1,
      pageAt: () => target,
      clearSelection: () => {},
      deselectImage: () => {},
      select,
    });
    run(surface, "tapSelect", { index: 0 }, { x: 1, y: 2 }, 4);
    expect(retained.current).toBe(false);
    expect(retained.stroke()).toBe(false);
    expect(select).not.toHaveBeenCalled();
  });

  it("expires retained lasso move operations", () => {
    let retained!: SelectionMoveJob;
    const lasso = {
      mode: "rect",
      origin: { x: 10, y: 10 },
      to: { x: 10, y: 10 },
      held: false,
      space: null,
    };
    const surface = surfaceWith({
      callbacks: {
        selectionMove: (job: SelectionMoveJob) => {
          retained = job;
        },
      },
      lasso,
      drawingSmartClip: false,
      baseScale: 1,
      userZoom: 1,
    });
    run(surface, "selectMove", [{ x: 50, y: 50 }]);
    expect(retained.current).toBe(false);
    retained.updatePoint();
    expect(lasso.to).toEqual({ x: 10, y: 10 });
  });

  it.each([false, true])("routes a rectangle move with Smart Clip=%s", (smartClip) => {
    const renderLasso = vi.fn();
    const renderSmartClip = vi.fn();
    const stopPress = vi.fn();
    const lasso = {
      box: { index: 0, width: 100, height: 100 },
      mode: "rect",
      origin: { x: 10, y: 10 },
      to: { x: 10, y: 10 },
      held: false,
      space: null,
    };
    const surface = surfaceWith({
      callbacks: { selectionMove: moveSelection },
      lasso,
      drawingSmartClip: smartClip,
      baseScale: 1,
      userZoom: 1,
      stopPress,
      renderer: { renderLasso, renderSmartClip },
    });
    run(surface, "selectMove", [{ x: 50, y: 50 }]);
    expect(lasso.to).toEqual({ x: 50, y: 50 });
    expect(stopPress).toHaveBeenCalledOnce();
    expect(renderLasso).toHaveBeenCalledTimes(smartClip ? 0 : 1);
    expect(renderSmartClip).toHaveBeenCalledTimes(smartClip ? 1 : 0);
  });

  it("starts a rectangular fallback on unruled pages through the plugin", () => {
    const p = page("p1", []);
    const flashReadout = vi.fn();
    const surface = surfaceWith({
      callbacks: { selectionStart: startSelection },
      toolState: { lassoMode: "lines" },
      drawingLock: false,
      drawingSmartClip: false,
      baseScale: 1,
      userZoom: 1,
      pageAt: () => p,
      clearSelection: () => {},
      deselectImage: () => {},
      startPress: () => {},
      flashReadout,
    });
    run(surface, "selectStart", { index: 0, width: 1000, height: 1000 }, { x: 100, y: 100 });
    expect(surface.lasso).toMatchObject({ mode: "rect", space: null });
    expect(flashReadout).toHaveBeenCalledWith("No lines on this page: selecting a rectangle");
  });

  it("starts line-space insertion at a ruled margin through the plugin", () => {
    const p = page("p1", []);
    p.backdrop = { kind: "ruled-wide" };
    const surface = surfaceWith({
      callbacks: { selectionStart: startSelection },
      toolState: { lassoMode: "lines" },
      drawingLock: false,
      drawingSmartClip: false,
      baseScale: 1,
      userZoom: 1,
      pageAt: () => p,
      clearSelection: () => {},
      deselectImage: () => {},
      startPress: () => {},
      flashReadout: () => {},
    });
    run(surface, "selectStart", { index: 0, width: 1000, height: 1000 }, { x: 10, y: 112 });
    expect(surface.lasso).toMatchObject({
      mode: "lines",
      space: { target: { block: 0, line: 2 } },
    });
  });

  it("does not disturb a selection if its plugin is unavailable at pointer down", () => {
    const clearSelection = vi.fn();
    const surface = surfaceWith({
      callbacks: { selectionStart: () => null },
      toolState: { lassoMode: "rect" },
      drawingLock: false,
      drawingSmartClip: false,
      clearSelection,
    });
    run(surface, "selectStart", { index: 0 }, { x: 10, y: 10 });
    expect(clearSelection).not.toHaveBeenCalled();
    expect(surface.lasso).toBeUndefined();
  });

  it.each([
    ["single", { x: 70, y: 80 }, { x: 70, y: 80 }],
    ["rect", { x: 12, y: 12 }, { x: 10, y: 10 }],
  ] as const)("uses the existing %s tap point", (mode, to, expected) => {
    const tapSelect = vi.fn((..._args: unknown[]) => {});
    const box = { index: 0, width: 100, height: 100 };
    const surface = surfaceWith({
      callbacks: { selectionFinish: finishSelection },
      lasso: { box, mode, origin: { x: 10, y: 10 }, to, held: false, space: null },
      activePage: {},
      baseScale: 1,
      userZoom: 1,
      drawingLock: false,
      drawingSmartClip: false,
      stopPress: () => {},
      renderer: null,
      offerStrokeTap: () => false,
      tapSelect,
    });
    run(surface, "selectEnd");
    expect(tapSelect).toHaveBeenCalledOnce();
    expect(tapSelect.mock.calls[0][1]).toEqual(expected);
  });

  it.each(["protection", "smartClip"] as const)("routes %s to the host action", (kind) => {
    const action = vi.fn();
    const surface = surfaceWith({
      callbacks: { selectionFinish: finishSelection },
      lasso: {
        box: { index: 0, width: 100, height: 100 },
        mode: "rect",
        origin: { x: 10, y: 10 },
        to: { x: 50, y: 50 },
        held: false,
        space: null,
      },
      activePage: {},
      baseScale: 1,
      userZoom: 1,
      drawingLock: kind === "protection",
      drawingSmartClip: kind === "smartClip",
      stopPress: () => {},
      renderer: null,
      lockRectangle: action,
      copySmartClip: action,
    });
    run(surface, "selectEnd");
    expect(action).toHaveBeenCalledOnce();
    expect(surface.drawingLock).toBe(false);
    expect(surface.drawingSmartClip).toBe(false);
  });

  it("routes a rectangular selection to the host geometry engine", () => {
    const selectInside = vi.fn();
    const surface = surfaceWith({
      callbacks: { selectionFinish: finishSelection },
      lasso: {
        box: { index: 0, width: 100, height: 100 },
        mode: "rect",
        origin: { x: 10, y: 10 },
        to: { x: 50, y: 50 },
        held: false,
        space: null,
      },
      activePage: {},
      baseScale: 1,
      userZoom: 1,
      drawingLock: false,
      drawingSmartClip: false,
      stopPress: () => {},
      renderer: null,
      selectInside,
    });
    run(surface, "selectEnd");
    expect(selectInside).toHaveBeenCalledOnce();
  });

  it("expires retained selection outcomes after the handler returns", () => {
    let retained!: SelectionFinishJob;
    const tapSelect = vi.fn();
    const surface = surfaceWith({
      callbacks: {
        selectionFinish: (job: SelectionFinishJob) => {
          retained = job;
        },
      },
      lasso: {
        box: { index: 0 },
        mode: "single",
        origin: { x: 1, y: 2 },
        to: { x: 3, y: 4 },
        held: false,
        space: null,
      },
      activePage: {},
      baseScale: 1,
      userZoom: 1,
      drawingLock: false,
      drawingSmartClip: false,
      stopPress: () => {},
      renderer: null,
      tapSelect,
    });
    run(surface, "selectEnd");
    expect(retained.current).toBe(false);
    retained.tap("end");
    expect(tapSelect).not.toHaveBeenCalled();
  });

  it("sequences pointer phases, including cancel, and expires retained actions", () => {
    const calls: string[] = [];
    let retained!: SelectionGestureJob;
    const surface = surfaceWith({
      callbacks: {
        selectionGesture: (job: SelectionGestureJob) => {
          retained = job;
          selectionGesture(job);
        },
      },
    });
    for (const phase of ["down", "move", "up", "cancel"] as const)
      run(surface, "routeSelectionGesture", phase, () => calls.push(phase));
    expect(calls).toEqual(["down", "move", "up", "cancel"]);
    expect(retained.current).toBe(false);
    retained.finish();
    expect(calls).toHaveLength(4);
  });

  it("discards only the unfinished selection when its plugin stops", () => {
    const clearWet = vi.fn();
    const stopPress = vi.fn();
    const selection = { pageId: "p1" };
    const surface = surfaceWith({
      lasso: {},
      selection,
      activePage: {},
      toolState: { tool: "select" },
      pressTool: null,
      drawingLock: true,
      drawingSmartClip: true,
      renderer: { clearWet },
      stopPress,
    });
    run(surface, "cancelPluginSelection");
    expect(surface.lasso).toBeNull();
    expect(surface.activePage).toBeNull();
    expect(surface.selection).toBe(selection);
    expect(surface.drawingLock).toBe(false);
    expect(surface.drawingSmartClip).toBe(false);
    expect(stopPress).toHaveBeenCalledOnce();
    expect(clearWet).toHaveBeenCalledOnce();
  });
});

describe("M7 selection notifications", () => {
  it("reports settled selection and clearing without exposing document elements", () => {
    const changes: Array<[string | null, boolean]> = [];
    const surface = surfaceWith({
      callbacks: {
        onSelectionChange: (page: string | null, selected: boolean) =>
          changes.push([page, selected]),
      },
      selection: null,
      imageSel: null,
      pressMenu: null,
      toolState: { tool: "select" },
      cancelGroupDrag: vi.fn(),
      endCrop: vi.fn(),
      syncSelectionOverlay: vi.fn(),
      syncImageOverlay: vi.fn(),
      editingTextView: () => null,
    });
    run(surface, "select", "p1", {
      strokes: [{ id: "s1" }],
      images: [],
      textBoxes: [],
      tables: [],
      graphs: [],
    });
    expect(changes).toEqual([["p1", true]]);
    run(surface, "clearSelection");
    expect(changes).toEqual([
      ["p1", true],
      [null, false],
    ]);
    run(surface, "select", "p1", {
      strokes: [],
      images: [],
      textBoxes: [],
      tables: [],
      graphs: [],
    });
    expect(changes.at(-1)).toEqual([null, false]);
  });
});

describe("wheel zoom", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  function wheelPane(zoom = 2) {
    vi.useFakeTimers();
    vi.stubGlobal("window", {
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
    });
    const applyZoom = vi.fn((next: number) => {
      surface.userZoom = next;
    });
    const scrollBy = vi.fn();
    const frame = vi.fn();
    const surface = surfaceWith({
      userZoom: zoom,
      minZoom: 0.8,
      cssH: 800,
      wheelZoomTimer: 0,
      direction: "vertical",
      applyZoom,
      scroller: { bounds: { maxY: 200 }, scrollBy },
      flashChrome: vi.fn(),
      requestFrame: frame,
    });
    function wheel(flags: Partial<WheelEvent> = {}) {
      const event = {
        deltaX: 0,
        deltaY: -120,
        deltaMode: 0,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        clientX: 417,
        clientY: 287,
        preventDefault: vi.fn(),
        ...flags,
      };
      run(surface, "onWheel", event);
      return event;
    }
    return { surface, applyZoom, scrollBy, frame, wheel };
  }

  it("rotates the ruler under the mouse wheel without scrolling or zooming the page", () => {
    const pane = wheelPane();
    const transformBy = vi.fn();
    pane.surface.ruler = { hit: () => true, transformBy };
    pane.wheel({ ctrlKey: false, deltaY: 100 });
    expect(transformBy).toHaveBeenLastCalledWith(1, 5);
    pane.wheel({ ctrlKey: false, shiftKey: true, deltaY: 100 });
    expect(transformBy).toHaveBeenLastCalledWith(1, 1);
    expect(pane.scrollBy).not.toHaveBeenCalled();
    expect(pane.applyZoom).not.toHaveBeenCalled();
    pane.wheel({ ctrlKey: true });
    expect(pane.applyZoom).toHaveBeenCalledOnce();
  });

  it.each([0, 1, 2])(
    "normalizes delta mode %s before bounding zoom, anchored to the pointer",
    (mode) => {
      const p = wheelPane();
      const event = p.wheel({ deltaMode: mode, deltaY: mode === 0 ? -120 : -3 });
      expect(event.preventDefault).toHaveBeenCalledOnce();
      expect(p.applyZoom).toHaveBeenLastCalledWith(2 * 1.15, 417, 287);
      expect(p.scrollBy).not.toHaveBeenCalled();
      p.wheel({ deltaMode: mode, deltaY: mode === 0 ? 120 : 3 });
      expect(p.surface.userZoom).toBeCloseTo(2, 12);
    },
  );

  it("uses the same gentle step for Cmd and preserves small trackpad deltas", () => {
    const p = wheelPane();
    p.wheel({ ctrlKey: false, metaKey: true });
    expect(p.surface.userZoom).toBeCloseTo(2 * 1.15, 12);
    p.wheel({ deltaY: -2.5 });
    expect(p.surface.userZoom).toBeCloseTo(2 * 1.15 * Math.exp(0.025), 12);
  });

  it("retains the existing minimum and maximum through many wheel steps", () => {
    const p = wheelPane(0.8);
    p.wheel();
    expect(p.surface.userZoom).toBeCloseTo(0.8 * 1.15, 12);
    for (let i = 0; i < 50; i++) p.wheel();
    expect(p.surface.userZoom).toBe(8);
    p.wheel({ deltaY: 120 });
    expect(p.surface.userZoom).toBeCloseTo(8 / 1.15, 12);
    for (let i = 0; i < 50; i++) p.wheel({ deltaY: 120 });
    expect(p.surface.userZoom).toBe(0.8);
  });

  it("waits until 160 ms after the last wheel event before settling detail", () => {
    const p = wheelPane();
    p.wheel();
    vi.advanceTimersByTime(100);
    p.wheel();
    vi.advanceTimersByTime(159);
    expect(p.frame).not.toHaveBeenCalled();
    expect(p.surface.wheelZoomTimer).not.toBe(0);
    vi.advanceTimersByTime(1);
    expect(p.frame).toHaveBeenCalledOnce();
    expect(p.surface.wheelZoomTimer).toBe(0);
  });

  it.each([0, 1, 2])("leaves ordinary scrolling unchanged for delta mode %s", (mode) => {
    const p = wheelPane();
    p.wheel({ ctrlKey: false, deltaMode: mode, deltaX: 2, deltaY: 3 });
    const unit = mode === 0 ? 1 : mode === 1 ? 16 : 800;
    expect(p.scrollBy).toHaveBeenCalledWith(2 * unit, 3 * unit);
    expect(p.applyZoom).not.toHaveBeenCalled();
  });
});

// --- Documents -------------------------------------------------------------------

/** A straight stroke from (x0, y) to (x1, y), three samples. */
function line(id: string, x0: number, x1: number, y: number, tool: Stroke["tool"] = "pen"): Stroke {
  const mid = (x0 + x1) / 2;
  return { id, color: "#000000", size: 2, tool, pts: [x0, y, 0.5, mid, y, 0.5, x1, y, 0.5] };
}

function page(id: string, strokes: Stroke[]): Page {
  const p = blankPage(id);
  p.strokes = strokes;
  return p;
}

function documentOf(...pages: Page[]): InkDocument {
  return { version: 3, view: { scrollY: 0, zoom: 1 }, pages } as unknown as InkDocument;
}

/** Where page `index` sits in layout space; only `index` and `id` matter here. */
function boxOf(doc: InkDocument, index: number): State {
  const p = doc.pages[index];
  return {
    index,
    id: p.id,
    x: 0,
    y: index * 2000,
    width: p.geometry.width,
    height: p.geometry.height,
  };
}

// --- Stroke ids ------------------------------------------------------------------

describe("stroke ids", () => {
  it("seeds from the highest s<N> id, not from the number of strokes", () => {
    const doc = documentOf(
      page("p1", [line("s1", 0, 10, 0), line("s10", 0, 10, 20)]),
      page("p2", [line("s4", 0, 10, 0)]),
    );
    expect(maxStrokeId(doc)).toBe(10);
  });

  it("is 0 for a document without strokes", () => {
    expect(maxStrokeId(documentOf(page("p1", [])))).toBe(0);
  });

  it("ignores ids that are not s followed by digits", () => {
    const doc = documentOf(
      page("p1", [
        line("x99", 0, 10, 0),
        line("s", 0, 10, 0),
        line("S50", 0, 10, 0),
        line("s12a", 0, 10, 0),
        line("s-40", 0, 10, 0),
        line("t70", 0, 10, 0),
        line("s3", 0, 10, 0),
      ]),
    );
    expect(maxStrokeId(doc)).toBe(3);
  });

  it("reads leading zeros as the number they spell", () => {
    expect(maxStrokeId(documentOf(page("p1", [line("s007", 0, 10, 0)])))).toBe(7);
  });
});

// --- Keyboard --------------------------------------------------------------------

interface Mods {
  meta?: boolean;
  ctrl?: boolean;
  shift?: boolean;
  alt?: boolean;
}

/** What is on screen when the key goes down. */
interface KeyScene {
  cropping?: boolean;
  editingText?: boolean;
  menuOpen?: boolean;
  imageSelected?: boolean;
  groupSelected?: boolean;
  pressMenu?: boolean;
  /** Pages run across… */
  row?: boolean;
  /** …and the page fits the pane top to bottom. */
  rowFits?: boolean;
  /** Cmd/Ctrl + the key is taken by the clipboard. */
  clipboardTakes?: boolean;
  unavailableTools?: string[];
}

interface Pressed {
  taken: boolean;
  prevented: boolean;
  calls: string[];
}

function press(
  key: string,
  mods: Mods = {},
  scene: KeyScene = {},
  target: unknown = null,
): Pressed {
  const calls: string[] = [];
  const record =
    (name: string) =>
    (...args: unknown[]): void => {
      calls.push(args.length > 0 ? `${name}(${args.map(String).join(",")})` : name);
    };
  const toolState = { tool: "pen" };
  const surface = surfaceWith({
    toolState,
    cropping: scene.cropping ? {} : null,
    pressMenu: scene.pressMenu ? {} : null,
    direction: scene.row ? "horizontal" : "vertical",
    scroller: { bounds: { minX: 0, minY: 0, maxX: 0, maxY: scene.rowFits ? 0 : 400 } },
    actionBar: { isMenuOpen: scene.menuOpen === true, closeMenu: record("closeMenu") },
    callbacks: {
      onChange: () => {},
      onToolChange: record("onToolChange"),
      isToolAvailable: (tool: string) => !scene.unavailableTools?.includes(tool),
    },
    editingTextView: () => (scene.editingText ? {} : null),
    clipboardKey: (event: KeyboardEvent) => {
      calls.push(`clipboard(${event.key})`);
      return scene.clipboardTakes === true;
    },
    liveImageSelection: () => (scene.imageSelected ? {} : null),
    liveSelection: () => (scene.groupSelected ? {} : null),
    undo: record("undo"),
    redo: record("redo"),
    endCrop: record("endCrop"),
    deleteSelectedImage: record("deleteSelectedImage"),
    deselectImage: record("deselectImage"),
    deleteSelection: record("deleteSelection"),
    clearSelection: record("clearSelection"),
    nextPage: record("nextPage"),
    previousPage: record("previousPage"),
    scrollStep: record("scrollStep"),
    setTool: (tool: string) => {
      toolState.tool = tool;
      record("setTool")(tool);
    },
    setHand: record("setHand"),
  });
  let prevented = false;
  const event = {
    key,
    metaKey: mods.meta === true,
    ctrlKey: mods.ctrl === true,
    shiftKey: mods.shift === true,
    altKey: mods.alt === true,
    target,
    preventDefault: () => {
      prevented = true;
    },
  };
  const taken = run<boolean>(surface, "handleKeyDown", event);
  return { taken, prevented, calls };
}

const TAKEN = { taken: true, prevented: true };
const TAKEN_QUIETLY = { taken: true, prevented: false };
const PASSED = { taken: false, prevented: false, calls: [] };

describe("handleKeyDown", () => {
  it("undoes with Cmd+Z or Ctrl+Z and redoes with Shift added", () => {
    expect(press("z", { meta: true })).toEqual({ ...TAKEN, calls: ["undo"] });
    expect(press("z", { ctrl: true })).toEqual({ ...TAKEN, calls: ["undo"] });
    expect(press("y", { ctrl: true })).toEqual({ ...TAKEN, calls: ["redo"] });
    expect(press("Z", { meta: true, shift: true })).toEqual({ ...TAKEN, calls: ["redo"] });
    expect(press("Z", { ctrl: true, shift: true })).toEqual({ ...TAKEN, calls: ["redo"] });
  });

  it("undoes even with a selection, a menu or a crop open", () => {
    const busy = { cropping: true, menuOpen: true, imageSelected: true, groupSelected: true };
    expect(press("z", { meta: true }, busy)).toEqual({ ...TAKEN, calls: ["undo"] });
  });

  it("leaves every key alone while a field has the focus", () => {
    expect(press("z", { meta: true }, {}, { tagName: "TEXTAREA" })).toEqual(PASSED);
    expect(press("p", {}, {}, { tagName: "INPUT" })).toEqual(PASSED);
    expect(press("Delete", {}, { groupSelected: true }, { tagName: "SELECT" })).toEqual(PASSED);
    expect(press("e", {}, {}, { tagName: "DIV", isContentEditable: true })).toEqual(PASSED);
  });

  it("does not mistake a plain element for a field", () => {
    expect(press("p", {}, {}, { tagName: "DIV", isContentEditable: false })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["setTool(pen)", "onToolChange(pen)"],
    });
  });

  it("switches tools with their letters, either case", () => {
    const tools: Array<[string, string]> = [
      ["p", "pen"],
      ["h", "highlighter"],
      ["e", "eraser"],
      ["v", "select"],
      ["s", "shape"],
      ["t", "text"],
      ["P", "pen"],
      ["E", "eraser"],
    ];
    for (const [key, tool] of tools) {
      expect(press(key)).toEqual({
        ...TAKEN_QUIETLY,
        calls: [`setTool(${tool})`, `onToolChange(${tool})`],
      });
    }
  });

  it("does not claim shortcuts for disabled plugin-owned tools", () => {
    for (const [key, tool] of [
      ["e", "eraser"],
      ["v", "select"],
      ["l", "laser"],
    ] as const) {
      expect(press(key, {}, { unavailableTools: [tool] })).toEqual(PASSED);
    }
    expect(press("p", {}, { unavailableTools: ["select"] })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["setTool(pen)", "onToolChange(pen)"],
    });
  });

  it("ignores tool letters with Alt, and offers them to the clipboard with Cmd", () => {
    expect(press("p", { alt: true })).toEqual(PASSED);
    expect(press("p", { meta: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(p)"],
    });
    expect(press("p", { ctrl: true, alt: true })).toEqual(PASSED);
  });

  it("passes keys it has no use for", () => {
    for (const key of ["x", "Tab", "Enter", "9", "ArrowLeft", "Escape", "Delete"]) {
      expect(press(key)).toEqual(PASSED);
    }
  });

  it("holds the hand with space, except on a button or in a text box (FineNotes#7)", () => {
    expect(press(" ")).toEqual({ ...TAKEN, calls: ["setHand(true)"] });
    expect(press(" ", {}, { editingText: true })).toEqual(PASSED);
    const button = { closest: (selector: string) => (selector.includes("button") ? {} : null) };
    expect(press(" ", {}, {}, button)).toEqual(PASSED);
  });

  it("lets go of the hand when space comes up, and only then", () => {
    const classes = new Set<string>();
    const scrollEl = {
      toggleClass: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
      addClass: (name: string) => classes.add(name),
      removeClass: (name: string) => classes.delete(name),
    };
    const surface = surfaceWith({ handHeld: false, scrollEl });
    run(surface, "setHand", true);
    expect(classes.has("is-hand")).toBe(true);
    run(surface, "handleKeyUp", { key: "x" });
    expect(surface.handHeld).toBe(true);
    classes.add("is-hand-dragging");
    run(surface, "handleKeyUp", { key: " " });
    expect(surface.handHeld).toBe(false);
    expect([...classes]).toEqual([]);
  });

  it("in crop mode: Enter keeps the crop, Escape drops it, Delete does nothing", () => {
    const crop = { cropping: true, imageSelected: true };
    expect(press("Enter", {}, crop)).toEqual({ ...TAKEN, calls: ["endCrop(true)"] });
    expect(press("Escape", {}, crop)).toEqual({ ...TAKEN, calls: ["endCrop(false)"] });
    expect(press("Delete", {}, crop)).toEqual({ ...TAKEN_QUIETLY, calls: [] });
    expect(press("Backspace", {}, crop)).toEqual({ ...TAKEN_QUIETLY, calls: [] });
  });

  it("in crop mode still takes other keys the usual way", () => {
    expect(press("p", {}, { cropping: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["setTool(pen)", "onToolChange(pen)"],
    });
    expect(press("PageDown", {}, { cropping: true })).toEqual({ ...TAKEN, calls: ["nextPage"] });
  });

  it("offers Cmd/Ctrl + a key to the clipboard, unless Alt or Shift is held or text is edited", () => {
    expect(press("c", { meta: true }, { clipboardTakes: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["clipboard(c)"],
    });
    expect(press("v", { ctrl: true }, { clipboardTakes: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["clipboard(v)"],
    });
    expect(press("c", { meta: true, alt: true }, { clipboardTakes: true })).toEqual(PASSED);
    expect(press("c", { meta: true, shift: true }, { clipboardTakes: true })).toEqual(PASSED);
    expect(press("c", { meta: true }, { clipboardTakes: true, editingText: true })).toEqual(PASSED);
  });

  it("goes on past a clipboard that refused the key", () => {
    expect(press("c", { meta: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(c)"],
    });
    expect(press("Delete", { meta: true }, { groupSelected: true })).toEqual({
      ...TAKEN,
      calls: ["clipboard(Delete)", "deleteSelection"],
    });
  });

  it("offers the clipboard its key while a crop is open (the clipboard refuses it there)", () => {
    expect(press("c", { meta: true }, { cropping: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(c)"],
    });
  });

  it("closes the selection's menu with Escape before anything else", () => {
    const scene = { menuOpen: true, imageSelected: true, groupSelected: true, pressMenu: true };
    expect(press("Escape", {}, scene)).toEqual({ ...TAKEN_QUIETLY, calls: ["closeMenu"] });
  });

  it("deletes or lets go of a selected picture", () => {
    const image = { imageSelected: true, groupSelected: true };
    expect(press("Delete", {}, image)).toEqual({ ...TAKEN, calls: ["deleteSelectedImage"] });
    expect(press("Backspace", {}, image)).toEqual({ ...TAKEN, calls: ["deleteSelectedImage"] });
    expect(press("Escape", {}, image)).toEqual({ ...TAKEN_QUIETLY, calls: ["deselectImage"] });
  });

  it("deletes or lets go of a lasso selection", () => {
    const group = { groupSelected: true, pressMenu: true };
    expect(press("Delete", {}, group)).toEqual({ ...TAKEN, calls: ["deleteSelection"] });
    expect(press("Backspace", {}, group)).toEqual({ ...TAKEN, calls: ["deleteSelection"] });
    expect(press("Escape", {}, group)).toEqual({ ...TAKEN_QUIETLY, calls: ["clearSelection"] });
  });

  it("closes a tap-and-hold bar with Escape, and leaves Delete alone there", () => {
    expect(press("Escape", {}, { pressMenu: true })).toEqual({
      ...TAKEN_QUIETLY,
      calls: ["clearSelection"],
    });
    expect(press("Delete", {}, { pressMenu: true })).toEqual(PASSED);
  });

  it("turns pages with Page Down and Page Up, without modifiers", () => {
    expect(press("PageDown")).toEqual({ ...TAKEN, calls: ["nextPage"] });
    expect(press("PageUp")).toEqual({ ...TAKEN, calls: ["previousPage"] });
    expect(press("PageDown", { alt: true })).toEqual(PASSED);
    expect(press("PageUp", { meta: true })).toEqual({
      taken: false,
      prevented: false,
      calls: ["clipboard(PageUp)"],
    });
  });

  it("scrolls a step with the arrow keys", () => {
    expect(press("ArrowDown")).toEqual({ ...TAKEN, calls: ["scrollStep(150)"] });
    expect(press("ArrowUp")).toEqual({ ...TAKEN, calls: ["scrollStep(-150)"] });
    expect(press("ArrowDown", { alt: true })).toEqual(PASSED);
    // A row whose page is taller than the pane still has somewhere to scroll.
    expect(press("ArrowDown", {}, { row: true })).toEqual({ ...TAKEN, calls: ["scrollStep(150)"] });
  });

  it("turns the page with the arrow keys on a row that fits the pane", () => {
    const fits = { row: true, rowFits: true };
    expect(press("ArrowDown", {}, fits)).toEqual({ ...TAKEN, calls: ["nextPage"] });
    expect(press("ArrowUp", {}, fits)).toEqual({ ...TAKEN, calls: ["previousPage"] });
    // A column never turns, whatever its scroll range.
    expect(press("ArrowDown", {}, { rowFits: true })).toEqual({
      ...TAKEN,
      calls: ["scrollStep(150)"],
    });
  });
});

// --- Diagnostics HUD -------------------------------------------------------------

/** A down, three moves and an up, as one pen stroke reports them. */
function strokeRecords(t: number): Array<Partial<PointerDebugRecord>> {
  return [
    { type: "down", pressure: 0.3, timeStamp: t },
    { type: "move", pressure: 0.5, coalesced: 3, timeStamp: t + 8 },
    { type: "move", pressure: 0.8, coalesced: 2, timeStamp: t + 24.6 },
    { type: "move", pressure: 0.6, coalesced: 1, timeStamp: t + 30 },
    { type: "up", pressure: 0, timeStamp: t + 40 },
  ];
}

interface Hud {
  record(partial: Partial<PointerDebugRecord>): void;
  mark(label: string): void;
  setDebug(on: boolean): void;
  text(): string;
  hidden(): boolean;
}

function hud(debug = true): Hud {
  let text = "";
  let hidden = !debug;
  const doc = documentOf(page("p1", [line("s1", 0, 10, 0), line("s2", 0, 10, 20)]), page("p2", []));
  const pointerHud = new PointerHud();
  const surface = surfaceWith({
    debug,
    hud: pointerHud,
    hudFrame: 0,
    hudLastVerdict: "-",
    hudEl: {
      setText: (value: string) => {
        text = value;
      },
      toggleClass: (cls: string, on: boolean) => {
        if (cls === "is-hidden") hidden = on;
      },
    },
    doc,
    pageIndex: 1,
    trackPointer: () => {},
    scheduleHud: () => {},
    hudGeometry: () => "GEOMETRY",
  });
  return {
    record: (partial) =>
      run(surface, "onPointerEvent", {
        type: "move",
        pointerType: "pen",
        pointerId: 1,
        pressure: 0,
        coalesced: 0,
        timeStamp: 0,
        ...partial,
      }),
    mark: (label) => pointerHud.mark(label),
    setDebug: (on) => run(surface, "setDebug", on),
    text: () => {
      run(surface, "renderHud");
      return text;
    },
    hidden: () => hidden,
  };
}

describe("the HUD's pointer lines", () => {
  it("starts empty", () => {
    expect(hud().text()).toBe(
      "\ncur mv=0 pts=0 gap=0ms maxP=0.00\nΣ dn=0 up=0 cx=0 commit=2\nshape -\n- p=0.00 page=2\nGEOMETRY",
    );
  });

  it("logs a stroke: its events, its moves and samples, the longest gap and top pressure", () => {
    const h = hud();
    for (const r of strokeRecords(100)) h.record(r);
    expect(h.text()).toBe(
      "dn m·3 up\ncur mv=3 pts=6 gap=17ms maxP=0.80\nΣ dn=1 up=1 cx=0 commit=2\nshape -\npen p=0.00 page=2\nGEOMETRY",
    );
  });

  it("counts the gap from pen-down to the first move", () => {
    const h = hud();
    h.record({ type: "down", timeStamp: 1000 });
    h.record({ type: "move", timeStamp: 1052.4, coalesced: 1, pressure: 0.2 });
    expect(h.text().split("\n")[1]).toBe("cur mv=1 pts=1 gap=52ms maxP=0.20");
  });

  it("starts each stroke's numbers afresh and keeps the totals", () => {
    const h = hud();
    for (const r of strokeRecords(0)) h.record(r);
    h.record({ type: "down", pointerType: "touch", pressure: 0.4, timeStamp: 500 });
    h.record({ type: "move", pointerType: "touch", pressure: 0.1, coalesced: 4, timeStamp: 505 });
    h.record({ type: "cancel", pointerType: "touch", pressure: 0.1, timeStamp: 510 });
    expect(h.text()).toBe(
      "dn m·3 up dn m·1 cx\ncur mv=1 pts=4 gap=5ms maxP=0.10\nΣ dn=2 up=1 cx=1 commit=2\nshape -\ntouch p=0.10 page=2\nGEOMETRY",
    );
  });

  it("keeps the last 30 entries of the log", () => {
    const h = hud();
    for (let i = 0; i < 12; i++) for (const r of strokeRecords(i * 100)) h.record(r);
    const log = h.text().split("\n")[0].split(" ");
    expect(log).toHaveLength(30);
    expect(log.slice(0, 3)).toEqual(["dn", "m·3", "up"]);
    expect(h.text().split("\n")[2]).toBe("Σ dn=12 up=12 cx=0 commit=2");
  });

  it("puts markers in the log, and a move after one starts a new run", () => {
    const h = hud();
    h.record({ type: "down", timeStamp: 0 });
    h.record({ type: "move", timeStamp: 5, coalesced: 1 });
    h.mark("hold");
    h.record({ type: "move", timeStamp: 10, coalesced: 1 });
    h.record({ type: "move", timeStamp: 15, coalesced: 1 });
    h.mark("snap?");
    expect(h.text().split("\n")[0]).toBe("dn m·1 hold m·2 snap?");
  });

  it("switched on, clears the log and the totals but not the stroke's numbers", () => {
    const h = hud();
    for (const r of strokeRecords(0)) h.record(r);
    h.setDebug(true);
    expect(h.hidden()).toBe(false);
    expect(h.text()).toBe(
      "\ncur mv=3 pts=6 gap=17ms maxP=0.80\nΣ dn=0 up=0 cx=0 commit=2\nshape -\npen p=0.00 page=2\nGEOMETRY",
    );
  });

  it("switched off, hides and counts nothing more", () => {
    const h = hud();
    h.setDebug(false);
    expect(h.hidden()).toBe(true);
    for (const r of strokeRecords(0)) h.record(r);
    h.setDebug(true);
    expect(h.text()).toBe(
      "\ncur mv=0 pts=0 gap=0ms maxP=0.00\nΣ dn=0 up=0 cx=0 commit=2\nshape -\n- p=0.00 page=2\nGEOMETRY",
    );
  });
});

// --- The stroke index behind the eraser and taps ----------------------------------

interface Ink {
  doc: InkDocument;
  surface: State;
  changes: string[];
  history: History;
  /** One whole-stroke eraser dab; true when it marked something new. */
  dab(pageIndex: number, x: number, y: number, radius?: number, filter?: string): boolean;
  /** One standard (partial) eraser dab. */
  cut(pageIndex: number, x: number, y: number, radius?: number): boolean;
  /** The eraser lifted on page `pageIndex`. */
  lift(pageIndex: number): void;
  /** Commit a finished stroke on page `pageIndex`. */
  commit(pageIndex: number, stroke: Stroke): void;
  /** The topmost stroke within `tolerance` of a point. */
  strokeAt(pageIndex: number, x: number, y: number, tolerance?: number): Stroke | null;
  clear(pageIndex: number): boolean;
  /** Undo in the model and re-read the document, as the surface's undo does. */
  undo(): void;
  pieces(): Map<string, Stroke[]>;
  marked(): Set<string>;
}

function ink(doc: InkDocument): Ink {
  const changes: string[] = [];
  const history = new History();
  const strokeIndex = new StrokeIndex();
  const strokeIds = new IdSequence("s");
  strokeIds.restart(strokeIdsOf(doc));
  const surface = surfaceWith({
    doc,
    editRevision: 0,
    rejoinHidden: new Set(),
    strokeIndex,
    strokeIds,
    eraseIds: new Set(),
    erasePieces: new Map(),
    eraseDirty: new Set(),
    eraseLast: null,
    erasePreview: null,
    eraserCursorEl: { addClass: () => {} },
    activePage: null,
    renderer: null,
    history,
    penDownAt: null,
    pageIndex: 0,
    toolState: { pressureEnabled: true },
    callbacks: {
      onChange: () => changes.push("change"),
      onStatus: () => changes.push("status"),
    },
    clearSelection: () => changes.push("clearSelection"),
  });
  const reread = (): void => {
    strokeIndex.rebuild(doc.pages);
  };
  reread();
  return {
    doc,
    surface,
    changes,
    history,
    dab: (pageIndex, x, y, radius = 4, filter = "all") =>
      run<boolean>(surface, "eraseWholeAt", doc.pages[pageIndex], { x, y }, radius, filter),
    cut: (pageIndex, x, y, radius = 4) =>
      run<boolean>(surface, "erasePartialAt", doc.pages[pageIndex], { x, y }, radius, "all"),
    lift: (pageIndex) => {
      surface.activePage = boxOf(doc, pageIndex);
      run(surface, "eraseCommit");
    },
    commit: (pageIndex, stroke) =>
      run(surface, "commitStroke", boxOf(doc, pageIndex), doc.pages[pageIndex], stroke),
    strokeAt: (pageIndex, x, y, tolerance = 2) =>
      run<Stroke | null>(surface, "strokeAt", doc.pages[pageIndex], { x, y }, tolerance),
    clear: (pageIndex) => {
      surface.pageIndex = pageIndex;
      return run<boolean>(surface, "clearStrokes");
    },
    undo: () => {
      history.undo(doc);
      reread();
    },
    pieces: () => surface.erasePieces as Map<string, Stroke[]>,
    marked: () => surface.eraseIds as Set<string>,
  };
}

/** Two pages with strokes at the same page coordinates, and a highlighter. */
function twoPages(): InkDocument {
  return documentOf(
    page("p1", [
      line("s1", 10, 110, 10),
      line("s2", 10, 110, 100),
      line("s3", 10, 110, 200, "highlighter"),
    ]),
    page("p2", [line("s4", 10, 110, 10), line("s5", 10, 110, 100)]),
  );
}

const ids = (p: Page): string[] => p.strokes.map((s) => s.id);

describe("whole-stroke erase", () => {
  it("routes a plugin dab through the real eraser and preserves undo", () => {
    const w = ink(twoPages());
    Object.assign(w.surface, {
      toolState: { eraserMode: "stroke", eraserFilter: "all" },
      eraseRuled: null,
      showEraserCursor: () => {},
      eraserSize: () => 8,
    });
    (w.surface.callbacks as { eraserDab: typeof eraseDab }).eraserDab = eraseDab;
    expect(run(w.surface, "eraseAt", boxOf(w.doc, 0), { x: 50, y: 10 })).toBe(true);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s2", "s3"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("routes a complete plugin gesture through erasing and undo", () => {
    const w = ink(twoPages());
    const box = boxOf(w.doc, 0);
    Object.assign(w.surface, {
      toolState: { tool: "eraser", eraserMode: "stroke", eraserFilter: "all" },
      eraseRuled: null,
      activePage: box,
      showEraserCursor: () => {},
      eraserSize: () => 8,
      renderDry: vi.fn(),
    });
    Object.assign(w.surface.callbacks as object, {
      eraserDab: eraseDab,
      eraserGesture: eraseGesture,
    });
    run(w.surface, "routeEraserGesture", "down", () =>
      run(w.surface, "eraseAt", box, { x: 50, y: 10 }),
    );
    run(w.surface, "routeEraserGesture", "up");
    expect(ids(w.doc.pages[0])).toEqual(["s2", "s3"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("ends an eraser press even when no dab was produced before shutdown", () => {
    const w = ink(twoPages());
    Object.assign(w.surface, {
      toolState: { tool: "pen" },
      pressTool: "eraser",
      eraseRuled: null,
      activePage: boxOf(w.doc, 0),
      renderDry: vi.fn(),
    });
    run(w.surface, "cancelPluginEraser");
    expect(w.surface.activePage).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("preserves the eraser filter through plugin routing", () => {
    const w = ink(twoPages());
    Object.assign(w.surface, {
      toolState: { eraserMode: "stroke", eraserFilter: "pen" },
      eraseRuled: null,
      showEraserCursor: () => {},
      eraserSize: () => 8,
    });
    (w.surface.callbacks as { eraserDab: typeof eraseDab }).eraserDab = eraseDab;
    expect(run(w.surface, "eraseAt", boxOf(w.doc, 0), { x: 50, y: 200 })).toBe(false);
    expect(w.marked().size).toBe(0);
  });

  it.each([
    ["eraser", null],
    ["pen", "eraser"],
  ])("discards an unfinished %s eraser preview when its plugin stops", (tool, pressTool) => {
    const w = ink(twoPages());
    Object.assign(w.surface, {
      toolState: { tool, eraserMode: "stroke", eraserFilter: "all" },
      eraseRuled: null,
      pressTool,
      showEraserCursor: () => {},
      eraserSize: () => 8,
      renderDry: vi.fn(),
    });
    (w.surface.callbacks as { eraserDab: typeof eraseDab }).eraserDab = eraseDab;
    w.surface.activePage = boxOf(w.doc, 0);
    expect(run(w.surface, "eraseAt", w.surface.activePage, { x: 50, y: 10 })).toBe(true);
    run(w.surface, "cancelPluginEraser");
    expect(w.surface.activePage).toBeNull();
    expect(w.marked().size).toBe(0);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("marks each stroke the eraser touches once, on its own page only", () => {
    const w = ink(twoPages());
    expect(w.dab(0, 50, 11)).toBe(true);
    expect(w.dab(0, 60, 9)).toBe(false);
    expect([...w.marked()]).toEqual(["s1"]);
    expect(w.dab(0, 50, 50)).toBe(false);
  });

  it("passes over strokes the filter keeps", () => {
    const w = ink(twoPages());
    expect(w.dab(0, 50, 200, 4, "pen")).toBe(false);
    expect(w.dab(0, 50, 10, 4, "highlighter")).toBe(false);
    expect(w.dab(0, 50, 200, 4, "highlighter")).toBe(true);
    expect([...w.marked()]).toEqual(["s3"]);
  });

  it("takes the marked strokes off their page as one undo step, and out of the index", () => {
    const w = ink(twoPages());
    w.dab(0, 50, 10);
    w.dab(0, 50, 100);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s3"]);
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5"]);
    expect(w.changes).toEqual(["status", "change"]);
    expect(w.marked().size).toBe(0);
    expect(w.dab(0, 50, 10)).toBe(false);
    expect(w.strokeAt(0, 50, 100)).toBeNull();
    // The other page's stroke at the same coordinates is untouched.
    expect(w.dab(1, 50, 10)).toBe(true);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("removes strokes marked on several pages in one step", () => {
    const w = ink(twoPages());
    (w.surface.eraseIds as Set<string>).add("s2").add("s4");
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s3"]);
    expect(ids(w.doc.pages[1])).toEqual(["s5"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5"]);
  });

  it("re-reads only the pages it erased on, and has them right in the index", () => {
    const w = ink(twoPages());
    const index = w.surface.strokeIndex as StrokeIndex;
    const rebuild = vi.spyOn(index, "rebuild");
    (w.surface.eraseIds as Set<string>).add("s2").add("s4");
    w.lift(0);
    expect(rebuild).not.toHaveBeenCalled();
    expect(w.strokeAt(0, 50, 100)).toBeNull();
    expect(w.strokeAt(1, 50, 10)).toBeNull();
    expect(w.strokeAt(1, 50, 100)?.id).toBe("s5");
    expect(w.strokeAt(0, 50, 10)?.id).toBe("s1");
  });

  it("records nothing when nothing was marked, or only ids no page holds", () => {
    const w = ink(twoPages());
    w.lift(0);
    (w.surface.eraseIds as Set<string>).add("s99");
    w.lift(0);
    expect(w.history.canUndo()).toBe(false);
    expect(w.changes).toEqual([]);
  });
});

describe("ruled erase", () => {
  /** Page 1 ruled wide (rules at 40, 80, 120 …): "dolor," on line 2, "below" on line 3. */
  function ruledInk(kind: "ruled-wide" | "blank" = "ruled-wide") {
    const doc = documentOf(
      page("p1", [
        line("dolor", 100, 160, 115),
        {
          id: "comma",
          color: "#000000",
          size: 2,
          tool: "pen",
          pts: [163, 121, 0.5, 161, 133, 0.5],
        },
        line("below", 100, 160, 155),
      ]),
    );
    doc.pages[0].backdrop = { kind };
    const w = ink(doc);
    const flashes: string[] = [];
    Object.assign(w.surface, { eraseRuled: null, flashReadout: (t: string) => flashes.push(t) });
    const start = (x: number, y: number): void =>
      run(w.surface, "startRuledErase", doc.pages[0], { x, y }, "all");
    const dab = (x: number, y: number): boolean =>
      run<boolean>(w.surface, "eraseRuledAt", doc.pages[0], w.surface.eraseRuled, { x, y }, 4);
    return { ...w, flashes, start, dab };
  }

  it("takes the word with its comma, and leaves the next line, in one undo step", () => {
    const w = ruledInk();
    w.start(100, 112);
    for (const x of [100, 130, 160, 165]) w.dab(x, 112);
    expect([...w.marked()].sort()).toEqual(["comma", "dolor"]);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["below"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["dolor", "comma", "below"]);
  });

  it("on a page without lines, says so and leaves the pass to the standard eraser", () => {
    const w = ruledInk("blank");
    w.start(100, 112);
    expect(w.surface.eraseRuled).toBeNull();
    expect(w.flashes).toEqual(["No lines on this page: erasing normally"]);
  });

  it("forgets the pass when the eraser lifts", () => {
    const w = ruledInk();
    w.start(100, 112);
    expect(w.surface.eraseRuled).not.toBeNull();
    w.lift(0);
    expect(w.surface.eraseRuled).toBeNull();
  });
});

describe("selecting by line", () => {
  it("takes ink by its line, commas with their words, and pictures and text boxes by their frames", async () => {
    const { writingLines } = await import("../../src/canvas/backdrop");
    const { lineSpan } = await import("../../src/canvas/ruled-ink");
    const p = page("p1", [
      line("before", 20, 80, 115), // line 2, left of the start
      line("dolor", 100, 160, 115), // line 2
      { id: "comma", color: "#000000", size: 2, tool: "pen", pts: [163, 121, 0.5, 161, 133, 0.5] },
      line("whole", 20, 900, 155), // line 3
      line("after", 300, 400, 195), // line 4, past the end
    ]);
    p.backdrop = { kind: "ruled-wide" };
    p.images = [{ id: "i1", path: "a.png", x: 30, y: 168, w: 40, h: 30 }]; // line 4, centre 50
    p.textBoxes = [{ id: "t1", x: 500, y: 92, w: 80, text: "x", color: "#000", fontSize: 16 }];
    const blocks = writingLines(p.backdrop, p.geometry);
    let picked: { strokes: Stroke[]; images: unknown[]; textBoxes: unknown[] } | null = null;
    const surface = surfaceWith({
      toolState: { tool: "select" },
      callbacks: { selectionCollect: collectSelection },
      pageAt: () => p,
      textBoxFrameOf: () => ({ x: 500, y: 92, w: 80, h: 24 }),
      select: (_id: string, els: typeof picked) => (picked = els),
    });
    const span = lineSpan(blocks, { x: 90, y: 112 }, { x: 250, y: 190 });
    run(surface, "selectOnLines", { index: 0 }, blocks, span);
    expect(picked!.strokes.map((s) => s.id)).toEqual(["dolor", "comma", "whole"]);
    expect(picked!.images).toHaveLength(1);
    expect(picked!.textBoxes).toHaveLength(1);
  });
});

describe("insert space from the margin", () => {
  async function marginDrag(dy: number, inkAbove = false) {
    const { writingLines } = await import("../../src/canvas/backdrop");
    const p = page("p1", [
      ...(inkAbove ? [line("above", 100, 160, 75)] : []),
      line("at", 100, 160, 115),
      line("below", 100, 160, 195),
    ]);
    p.backdrop = { kind: "ruled-wide" };
    const doc = documentOf(p);
    const applied: unknown[] = [];
    const flashes: string[] = [];
    const surface = surfaceWith({
      doc,
      callbacks: { selectionGesture, selectionFinish: finishSelection },
      pressTimer: 0,
      renderer: null,
      activePage: null,
      pageAt: () => p,
      textBoxFrameOf: () => ({ x: 0, y: 0, w: 0, h: 0 }),
      flashReadout: (t: string) => flashes.push(t),
      applyCommand: (c: { apply(d: InkDocument): void }) => {
        applied.push(c);
        c.apply(doc);
      },
    });
    surface.lasso = {
      box: { index: 0 },
      mode: "lines",
      origin: { x: 10, y: 112 },
      to: { x: 10, y: 112 + dy },
      held: false,
      lines: writingLines(p.backdrop, p.geometry),
      space: { target: { block: 0, line: 2 }, count: 0, plan: null, text: "" },
    };
    run(surface, "dragSpace", surface.lasso, (surface.lasso as State).space);
    run(surface, "routeSelectionGesture", "up", () => run(surface, "selectEnd"));
    return { p, applied, flashes };
  }

  it("a drag of two lines moves the line and what is below it down by two", async () => {
    const { p, applied, flashes } = await marginDrag(78);
    expect(applied).toHaveLength(1);
    expect(p.strokes.map((s) => s.pts[1])).toEqual([195, 275]);
    expect(flashes.at(-1)).toBe("Insert 2 lines");
  });

  it("a drag up closes the empty lines above, as many as there are", async () => {
    const { p, applied, flashes } = await marginDrag(-120);
    expect(applied).toHaveLength(1);
    expect(p.strokes.map((s) => s.pts[1])).toEqual([35, 115]);
    expect(flashes.at(-1)).toBe("Remove 2 lines");
  });

  it("a drag up right under ink removes nothing, and says so", async () => {
    const { applied, flashes } = await marginDrag(-40, true);
    expect(applied).toHaveLength(0);
    expect(flashes.at(-1)).toBe("No empty lines to remove here");
  });

  it("a drag that ends where it began does nothing", async () => {
    const { applied } = await marginDrag(5);
    expect(applied).toHaveLength(0);
  });
});

describe("spaceReadout", () => {
  it("says what the drag will do", async () => {
    const { spaceReadout } = await import("../../src/view/ink-surface");
    const plan = { command: null, moved: 1, spilled: 0, addedPages: 0 };
    expect(spaceReadout({ ...plan, lines: 1 })).toBe("Insert 1 line");
    expect(spaceReadout({ ...plan, lines: -3 })).toBe("Remove 3 lines");
    expect(spaceReadout({ ...plan, lines: 2, spilled: 2, addedPages: 1 })).toBe(
      "Insert 2 lines · some ink moves to the next page · adds a page",
    );
    expect(spaceReadout({ ...plan, lines: 2, spilled: 2, addedPages: 2 })).toContain("adds pages");
  });
});

describe("editing menu revisions", () => {
  it("refreshes the visible editing actions after advancing the host revision", () => {
    let revision = 0;
    const refreshed: number[] = [];
    const surface = surfaceWith({
      editRevision: 0,
      actionBar: { isShown: true },
      reportStatus: () => {},
      syncPageTabs: () => {},
      syncSectionRibbons: () => {},
      syncSpaceHandles: () => {},
      syncCommentMarkers: () => {},
      syncActionBar: () => refreshed.push(revision),
      callbacks: { onChange: () => revision++ },
    });
    run(surface, "changed", ["p1"]);
    expect(refreshed).toEqual([1]);
  });
});

describe("Add to contents on a selection", () => {
  it("offers the heading's left and middle to the host, and lets the selection go", () => {
    const p = page("p1", [line("h", 100, 300, 115)]);
    const doc = documentOf(blankPage("p0"), p);
    const added: unknown[] = [];
    let cleared = 0;
    const surface = surfaceWith({
      doc,
      palette: [],
      toolState: {},
      callbacks: { onAddSection: (...args: unknown[]) => added.push(args) },
      groupBounds: () => ({ minX: 100, minY: 105, maxX: 300, maxY: 125 }),
      clearSelection: () => cleared++,
    });
    const sel = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const actions = run<Array<{ id: string; run?: () => void }>>(surface, "groupActions", sel);
    const add = actions.find((a) => a.id === "contents");
    add?.run?.();
    expect(added).toEqual([[1, { x: 100, y: 115 }, ["h"]]]);
    expect(cleared).toBe(1);
  });

  it("sits above Link to under Turn into, with Comment after it, and Delete last", () => {
    const p = page("p1", [line("h", 100, 300, 115)]);
    const comments: unknown[] = [];
    const surface = surfaceWith({
      doc: documentOf(p),
      palette: [],
      toolState: {},
      callbacks: {
        editingActions: contentMenu,
        onAddSection: () => undefined,
        onLinkStrokes: () => undefined,
        onAddComment: (...args: unknown[]) => comments.push(args),
      },
      groupBounds: () => ({ minX: 100, minY: 105, maxX: 300, maxY: 125 }),
      shapeStyleActions: () => [],
      clearSelection: () => undefined,
    });
    const sel = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const actions = run<SelectionAction[]>(surface, "groupActions", sel);
    const { rows } = menuLayout(actions);
    const turn = rows.find((r) => r.kind === "submenu");
    const into = turn?.kind === "submenu" ? turn.actions.map((a) => a.id) : [];
    expect(into.indexOf("contents")).toBeLessThan(into.indexOf("link"));
    expect(into.indexOf("link")).toBeLessThan(into.indexOf("comment"));
    // The flips are one segmented row with the style; Delete is the menu's foot.
    const flip = rows.find((r) => r.kind === "segments" && r.label === "Flip");
    expect(flip?.kind === "segments" && flip.actions.map((a) => a.id)).toEqual([
      "flip-x",
      "flip-y",
    ]);
    const last = rows[rows.length - 1];
    expect(last.kind === "action" && last.action.id).toBe("delete");
    // A comment is pinned at the selection's top-right corner.
    actions.find((a) => a.id === "comment")?.run?.();
    expect(comments).toEqual([[0, { x: 300, y: 105 }, actionResources]]);
  });

  it("is not offered when the host takes no sections", () => {
    const p = page("p1", [line("h", 100, 300, 115)]);
    const surface = surfaceWith({
      doc: documentOf(p),
      palette: [],
      toolState: {},
      callbacks: {},
      groupBounds: () => ({ minX: 100, minY: 105, maxX: 300, maxY: 125 }),
    });
    const sel = { pageId: "p1", strokes: p.strokes, images: [], textBoxes: [] };
    const actions = run<Array<{ id: string }>>(surface, "groupActions", sel);
    expect(actions.some((a) => a.id === "contents")).toBe(false);
  });
});

describe("handwritten links", () => {
  function linked() {
    const p = page("p1", [line("fir", 100, 200, 115), line("rest", 300, 400, 115)]);
    p.links = [{ id: "l1", strokes: ["fir"], target: "Signals#FIR" }];
    const doc = documentOf(p);
    const asked: unknown[] = [];
    const opened: string[] = [];
    const applied: Array<{ apply(d: InkDocument): void }> = [];
    const offered: unknown[] = [];
    const surface = surfaceWith({
      doc,
      baseScale: 1,
      userZoom: 1,
      linkSuggestions: new Map(),
      wordFlags: new Map(),
      callbacks: {
        editingActions: contentMenu,
        onLinkStrokes: (...args: unknown[]) => asked.push(args),
        onOpenLink: (target: string) => opened.push(target),
        onSuggestedLink: (...args: unknown[]) => offered.push(args),
      },
      clearSelection: () => {},
      applyCommand: (c: { apply(d: InkDocument): void }) => {
        applied.push(c);
        c.apply(doc);
      },
    });
    const actions = (ids: string[]) =>
      run<Array<{ id: string; label: string; run?: () => void }>>(
        surface,
        "linkActions",
        {
          pageId: "p1",
          strokes: p.strokes.filter((s) => ids.includes(s.id)),
          images: [],
          textBoxes: [],
        },
        0,
      );
    return { p, doc, surface, asked, opened, applied, offered, actions };
  }

  it("offers Link to… for unlinked ink", () => {
    const l = linked();
    const acts = l.actions(["rest"]);
    expect(acts.map((a) => a.label)).toEqual(["Link to…"]);
    acts[0].run?.();
    expect(l.asked).toEqual([[0, ["rest"], null, actionResources]]);
  });

  it("offers Change, Open and Remove for linked ink", () => {
    const l = linked();
    const acts = l.actions(["fir"]);
    expect(acts.map((a) => a.label)).toEqual(["Change link", "Open link", "Remove link"]);
    acts[0].run?.();
    expect(l.asked).toEqual([[0, ["fir"], "Signals#FIR", actionResources]]);
    acts[1].run?.();
    expect(l.opened).toEqual(["Signals#FIR"]);
    acts[2].run?.();
    expect(l.p.links).toBeUndefined();
  });

  it("offers nothing without a host to ask, or without ink", () => {
    const l = linked();
    l.surface.callbacks = {};
    expect(l.actions(["fir"])).toEqual([]);
    const k = linked();
    expect(k.actions([])).toEqual([]);
  });

  it("removes the annotation menu when its plugin stops and keeps existing link taps", () => {
    const l = linked();
    Object.assign(l.surface.callbacks as object, { editingActions: () => null });
    expect(l.actions(["fir"])).toEqual([]);
    expect(run<boolean>(l.surface, "openLinkAt", l.p, { x: 150, y: 115 }, 6)).toBe(true);
    expect(l.opened).toEqual(["Signals#FIR"]);
  });

  it("a finger tap on linked ink, or just under it, opens the link; elsewhere it does not", () => {
    const l = linked();
    const tap = (x: number, y: number) => run<boolean>(l.surface, "openLinkAt", l.p, { x, y }, 6);
    expect(tap(150, 115)).toBe(true);
    expect(tap(150, 125)).toBe(true); // the underline
    expect(tap(350, 115)).toBe(false);
    expect(tap(150, 300)).toBe(false);
    expect(l.opened).toEqual(["Signals#FIR", "Signals#FIR"]);
  });

  it("a finger tap on a [[link]] written by hand offers to link it; linked ink is no longer offered", () => {
    const l = linked();
    run(l.surface, "setLinkSuggestions", "p1", [
      { target: "Systems", strokeIds: ["rest"] },
      { target: "Signals", strokeIds: ["fir"] }, // already linked: not offered
    ]);
    const tap = (x: number, y: number) => run<boolean>(l.surface, "openLinkAt", l.p, { x, y }, 6);
    expect(tap(350, 115)).toBe(true);
    expect(l.offered).toEqual([[0, ["rest"], "Systems"]]);
    expect(tap(150, 115)).toBe(true); // the real link opens, as before
    expect(l.opened).toEqual(["Signals#FIR"]);
    run(l.surface, "setLinkSuggestions", "p1", []);
    expect(tap(350, 115)).toBe(false);
  });
});

describe("erasing a linked word", () => {
  function linkedInk() {
    const doc = twoPages();
    doc.pages[0].links = [{ id: "l1", strokes: ["s1", "s2"], target: "Signals" }];
    return ink(doc);
  }

  it("whole-stroke mode takes every stroke of the link", () => {
    const w = linkedInk();
    expect(w.dab(0, 50, 11)).toBe(true);
    expect([...w.marked()].sort()).toEqual(["s1", "s2"]);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s3"]);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("standard mode never cuts it: touching it takes all of it", () => {
    const w = linkedInk();
    expect(w.cut(0, 60, 10)).toBe(true);
    expect(w.pieces().size).toBe(0);
    expect([...w.marked()].sort()).toEqual(["s1", "s2"]);
    expect(w.cut(0, 60, 50)).toBe(false); // nowhere near any ink
  });

  it("a pass that cuts plain ink and takes a linked word is one undo step", () => {
    const w = linkedInk();
    w.cut(0, 60, 200); // the highlighter, not linked: cut
    w.cut(0, 60, 10); // the link: taken whole
    expect([...w.pieces().keys()]).toEqual(["s3"]);
    w.lift(0);
    expect(ids(w.doc.pages[0]).filter((id) => ["s1", "s2"].includes(id))).toEqual([]);
    expect(w.history.canUndo()).toBe(true);
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(w.history.canUndo()).toBe(false);
  });
});

describe("partial erase", () => {
  it("cuts a stroke into pieces with fresh ids above every id in the document", () => {
    const w = ink(twoPages());
    expect(w.cut(0, 60, 10)).toBe(true);
    const pieces = w.pieces().get("s1") ?? [];
    expect(pieces.map((p) => p.id)).toEqual(["s6", "s7"]);
    // The document is untouched until the eraser lifts.
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("replaces the originals on lift, and the index then holds the pieces", () => {
    const w = ink(twoPages());
    w.cut(0, 60, 10);
    w.lift(0);
    expect(ids(w.doc.pages[0])).toEqual(["s6", "s7", "s2", "s3"]);
    expect(w.changes).toEqual(["status", "change"]);
    expect(w.strokeAt(0, 20, 10)?.id).toBe("s6");
    expect(w.strokeAt(0, 100, 10)?.id).toBe("s7");
    expect(w.strokeAt(0, 60, 10)).toBeNull();
    w.undo();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(w.strokeAt(0, 60, 10)?.id).toBe("s1");
  });
});

describe("committing a stroke", () => {
  it("adds it to its page and to the index at once", () => {
    const w = ink(twoPages());
    w.commit(1, line("s6", 10, 110, 300));
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5", "s6"]);
    expect(w.changes).toEqual(["status", "change"]);
    expect(w.strokeAt(1, 50, 300)?.id).toBe("s6");
    expect(w.strokeAt(0, 50, 300)).toBeNull();
  });
});

describe("strokeAt", () => {
  it("finds the topmost stroke near a point", () => {
    const doc = twoPages();
    doc.pages[0].strokes.push(line("s9", 40, 80, 10));
    const w = ink(doc);
    expect(w.strokeAt(0, 50, 10)?.id).toBe("s9");
    expect(w.strokeAt(0, 100, 10)?.id).toBe("s1");
    expect(w.strokeAt(0, 50, 30)).toBeNull();
  });

  it("reaches as far as half the stroke's width plus the tolerance", () => {
    const w = ink(twoPages());
    // Size 2: 1 px of ink either side of the centreline, then 2 px of slack.
    expect(w.strokeAt(0, 50, 13)?.id).toBe("s1");
    expect(w.strokeAt(0, 50, 13.5)).toBeNull();
  });
});

describe("clearStrokes", () => {
  it("empties the page being read in one step, and only that page", () => {
    const w = ink(twoPages());
    expect(w.clear(1)).toBe(true);
    expect(ids(w.doc.pages[1])).toEqual([]);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    expect(w.changes).toEqual(["clearSelection", "status", "change"]);
    expect(w.dab(1, 50, 10)).toBe(false);
    expect(w.dab(0, 50, 10)).toBe(true);
    w.undo();
    expect(ids(w.doc.pages[1])).toEqual(["s4", "s5"]);
  });

  it("does nothing on a page without strokes", () => {
    const w = ink(documentOf(page("p1", []), page("p2", [line("s1", 0, 10, 0)])));
    expect(w.clear(0)).toBe(false);
    expect(w.history.canUndo()).toBe(false);
    expect(w.changes).toEqual([]);
  });
});

// --- Layout: a pane with no size yet ------------------------------------------------

interface Pane {
  surface: State;
  frames: Array<() => void>;
  resized: Array<[number, number, number]>;
  /** Run queued frames until none is left; how many ran. */
  drain(): number;
}

function pane(width: number, height: number, devicePixelRatio?: number): Pane {
  const frames: Array<() => void> = [];
  const resized: Array<[number, number, number]> = [];
  vi.stubGlobal("window", {
    devicePixelRatio,
    requestAnimationFrame: (fn: () => void) => frames.push(fn),
  });
  vi.stubGlobal("document", { body: { hasClass: () => false } });
  const doc = documentOf(page("p1", []));
  const surface = surfaceWith({
    renderer: {
      setLayout: () => {},
      resize: (w: number, h: number, dpr: number) => resized.push([w, h, dpr]),
    },
    surfaceEl: {
      clientWidth: width,
      clientHeight: height,
      ownerDocument: { visibilityState: "visible" },
    },
    sizeWait: new SizeWait(),
    hudLayouts: 0,
    debug: false,
    doc,
    direction: "vertical",
    pageIndex: 0,
    pinch: null,
    zoomInitialised: true,
    baseScale: 1,
    userZoom: 1,
    minZoom: 1,
    scroller: { position: { x: 0, y: 0 }, setPosition: () => {} },
    updateZoomFloor: () => {},
    ensurePaperSize: () => {},
    syncViewport: () => {},
    settleIfIdle: () => {},
    renderAll: () => {},
    schedulePrefetch: () => {},
  });
  return {
    surface,
    frames,
    resized,
    drain: () => {
      let ran = 0;
      while (frames.length > 0) {
        frames.shift()?.();
        ran++;
      }
      return ran;
    },
  };
}

describe("layout", () => {
  it("tries again for 60 frames while the pane has no size, then leaves it to the observer", () => {
    const p = pane(0, 0);
    run(p.surface, "layout");
    expect(p.drain()).toBe(60);
    expect(p.resized).toEqual([]);
  });

  it("counts a pane with only one side as having no size", () => {
    const wide = pane(800, 0);
    run(wide.surface, "layout");
    expect(wide.drain()).toBe(60);
    const tall = pane(0, 600);
    run(tall.surface, "layout");
    expect(tall.drain()).toBe(60);
  });

  it("gets its full budget back once the pane has been measured", () => {
    const p = pane(0, 0);
    run(p.surface, "layout");
    for (let i = 0; i < 10; i++) p.frames.shift()?.();
    p.frames.length = 0;
    p.surface.surfaceEl = { clientWidth: 800, clientHeight: 600, ownerDocument: document };
    run(p.surface, "layout");
    expect(p.resized).toHaveLength(1);
    p.surface.surfaceEl = { clientWidth: 0, clientHeight: 0, ownerDocument: document };
    run(p.surface, "layout");
    expect(p.drain()).toBe(60);
  });

  it("does nothing once destroyed", () => {
    const p = pane(0, 0);
    p.surface.renderer = null;
    run(p.surface, "layout");
    expect(p.frames).toHaveLength(0);
  });

  it("backs the canvases at the device pixel ratio, at most 3", () => {
    const cases: Array<[number | undefined, number]> = [
      [1, 1],
      [2, 2],
      [2.5, 2.5],
      [3, 3],
      [4, 3],
      [0, 1],
      [undefined, 1],
    ];
    for (const [dpr, expected] of cases) {
      const p = pane(800, 600, dpr);
      run(p.surface, "layout");
      expect(p.resized).toEqual([[800, 600, expected]]);
    }
  });
});

// --- The wet stroke (2026-09-30) ---------------------------------------------------

describe("the wet stroke", () => {
  /** A surface in the middle of a stroke, and every set of runs it hands the renderer. */
  function writing(pressure: boolean) {
    const drawn: InkRun[][] = [];
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: pressure });
    const surface = surfaceWith({
      wetFrame: 7,
      wetTracer: null,
      wetRevision: -1,
      builder,
      activePage: { index: 0 },
      snap: null,
      renderer: { renderWetRuns: (_page: number, runs: InkRun[]) => drawn.push(runs) },
      currentStyle: () => ({ color: "#000", size: 3, tool: "pen", usePressure: pressure }),
    });
    const frame = (): InkRun[] => {
      run(surface, "drawWet");
      return drawn[drawn.length - 1];
    };
    return { builder, surface, frame };
  }

  it("draws what the pen kept, and nothing ahead of it", () => {
    const { builder, frame } = writing(false);
    builder.add({ x: 0, y: 0, pressure: 0.5 });
    builder.add({ x: 5, y: 0, pressure: 0.5 });
    // Straight to the pen's last point: the half segment still waits for the next.
    expect(frame()).toEqual([{ width: 3, pts: [0, 0, 2.5, 0, 5, 0] }]);
  });

  it("traces each kept point once, and a finished stroke looks as it did wet", () => {
    const { builder, surface, frame } = writing(true);
    const pts = [0, 0, 0.3, 4, 1, 0.35, 8, 3, 0.45, 12, 2, 0.4, 16, 5, 0.3];
    for (let i = 0; i < pts.length; i += 3) {
      builder.add({ x: pts[i], y: pts[i + 1], pressure: pts[i + 2] });
      frame();
    }
    const tracer = surface.wetTracer as InkTracer;
    expect(tracer.length).toBe(5);
    expect(frame()).toEqual(inkRuns(builder.points(), penOptions(3, true)));
  });

  it("traces the stroke afresh when the first pressure reading rewrites its start", () => {
    const { builder, surface, frame } = writing(true);
    builder.add({ x: 0, y: 0, pressure: 0 }); // no reading yet: the fallback
    frame();
    const first = surface.wetTracer;
    builder.add({ x: 5, y: 0, pressure: 0.2 }); // fills in the point before it
    const runs = frame();
    expect(surface.wetTracer).not.toBe(first);
    expect(runs).toEqual(inkRuns(builder.points(), penOptions(3, true)));
    expect(runs[0].width).toBeCloseTo(2 * 3 * (0.5 - 0.6 * 0.3), 9);
  });
});

describe("a stroke's first pressure", () => {
  function opts(pressureEnabled: boolean, penPressure: number | null): Record<string, unknown> {
    const surface = surfaceWith({
      penPressure,
      toolState: { pressureEnabled },
      atFitZoom: (v: number) => v,
    });
    return run(surface, "builderOpts");
  }

  it("is the last stroke's median until the pen reads its own", () => {
    expect(opts(true, 0.23).fallbackPressure).toBe(0.23);
    expect(opts(true, null).fallbackPressure).toBe(0.5);
    expect(opts(false, 0.23).fallbackPressure).toBe(0.5);
  });
});

describe("smoothing a pen whose positions arrive rounded (FineNotes#1)", () => {
  function opts(rounded: boolean, coalesced: boolean): Record<string, unknown> {
    const surface = surfaceWith({
      penPressure: null,
      toolState: { pressureEnabled: false },
      atFitZoom: (v: number) => v,
      pointerInput: { strokeRounded: rounded },
      coalescedInput: coalesced,
    });
    return run(surface, "builderOpts");
  }

  it("smooths from both sides, and keeps densify where samples are sparse", () => {
    expect(opts(true, false)).toMatchObject({ smoothing: "centred", densify: true });
    expect(opts(true, true)).toMatchObject({ smoothing: "centred", densify: false });
  });

  it("leaves a pen with exact positions alone", () => {
    expect(opts(false, false)).toMatchObject({ smoothing: "off", densify: true });
    expect(opts(false, true)).toMatchObject({ smoothing: "off", densify: false });
  });
});

// --- A Pencil whose contact flickered (2026-10-01) ---------------------------------

describe("resumeLifted", () => {
  /** A page with one stroke just committed, lifted at (40, 10) a moment ago. */
  function lifted(liftedMsAgo = 10, style: Partial<Stroke> = {}) {
    const w = ink(documentOf(page("p1", [line("s1", 10, 110, 100)])));
    const builder = new StrokeBuilder({ minDistance: 1, pressureEnabled: false });
    builder.add({ x: 10, y: 10, pressure: 0 });
    builder.addFinal({ x: 40, y: 10, pressure: 0 });
    const stroke: Stroke = { ...line("s2", 10, 40, 10), ...style };
    const command = run(w.surface, "commitStroke", boxOf(w.doc, 0), w.doc.pages[0], stroke);
    Object.assign(w.surface, {
      lastLift: {
        t: performance.now() - liftedMsAgo,
        boxIndex: 0,
        pageId: "p1",
        x: 40,
        y: 10,
        builder,
        stroke,
        command,
        penDownAt: 1234,
      },
      penDownAt: 9999,
      circleLoop: null,
      offPageCommand: null,
      debug: false,
      diagSums: { rejoins: 0 },
      userZoom: 1,
      atFitZoom: (v: number) => v,
      currentStyle: () => ({ color: "#000000", size: 2, tool: "pen" }),
    });
    const resume = (x: number, y: number): StrokeBuilder | null =>
      run(w.surface, "resumeLifted", boxOf(w.doc, 0), { x, y });
    return { w, builder, resume };
  }

  it("keeps the committed piece available for saving and stages its continuation", () => {
    const { w, builder, resume } = lifted();
    expect(resume(41, 11)).toBe(builder);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
    expect(w.strokeAt(0, 25, 10)?.id).toBe("s2");
    expect(w.history.canRedo()).toBe(false);
    // The whole stroke keeps the time its first piece went down.
    expect(w.surface.penDownAt).toBe(1234);
    expect((w.surface.diagSums as { rejoins: number }).rejoins).toBe(1);
    expect(w.surface.lastLift).toBeNull();
  });

  it("rejoins the real committed stroke through the pen plugin start", () => {
    const { w, builder } = lifted();
    const box = boxOf(w.doc, 0);
    const drawWet = vi.fn();
    Object.assign(w.surface, {
      activePage: box,
      toolState: { tool: "pen" },
      callbacks: { ...(w.surface.callbacks as object), penStart: startPen },
      startTextMark: () => false,
      restartHold: vi.fn(),
      watchCircleHold: vi.fn(),
      drawWet,
    });
    run(w.surface, "inkDown", box, { x: 41, y: 11 }, { pressure: 0, pointerType: "pen" });
    expect(w.surface.builder).toBe(builder);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
    expect(w.history.canRedo()).toBe(false);
    expect(drawWet).toHaveBeenCalledOnce();
  });

  function staged() {
    const { w } = lifted();
    const box = boxOf(w.doc, 0);
    Object.assign(w.surface, {
      activePage: box,
      toolState: { tool: "pen" },
      pressTool: null,
      callbacks: { ...(w.surface.callbacks as object), penStart: startPen },
      startTextMark: () => false,
      restartHold: vi.fn(),
      watchCircleHold: vi.fn(),
      drawWet: vi.fn(),
      rulerPointerDrag: null,
      rulerInkBlocked: false,
      markDrawing: vi.fn(),
      endZoomDrag: () => false,
      finishCellTap: () => false,
      finishTextDismiss: () => false,
      circlePress: null,
      circleDrag: false,
      cancelCircleHold: vi.fn(),
      holdAnchor: null,
      stopHold: vi.fn(),
      wetFrame: 0,
      scribbleErase: () => false,
      snapOnLift: () => false,
      recordDiagnostic: vi.fn(),
      highlightLine: () => null,
      notePracticeInput: vi.fn(),
      noteCircleLoop: vi.fn(),
      noteOffPage: vi.fn(),
      gestureOf: () => ({ cancel: (pageBox: unknown) => run(w.surface, "inkCancel", pageBox) }),
    });
    run(w.surface, "inkDown", box, { x: 41, y: 11 }, { pressure: 0, pointerType: "pen" });
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
    return { w, box };
  }

  it("commits rejoined ink safely when the pen plugin stops", () => {
    const { w } = staged();
    run(w.surface, "finishPluginPen");
    expect(w.doc.pages[0].strokes).toHaveLength(2);
    expect(w.doc.pages[0].strokes[1].pts[0]).toBe(10);
    w.history.undo(w.doc);
    expect(ids(w.doc.pages[0])).toEqual(["s1"]);
    w.history.redo(w.doc);
    expect(w.doc.pages[0].strokes).toHaveLength(2);
  });

  it("does not apply a late pointer release after document replacement", () => {
    const { w, box } = staged();
    const replacement = documentOf(page("p1", [line("s2", 80, 100, 10)]));
    const discardStroke = vi.fn();
    Object.assign(w.surface, {
      pointerInput: { discardStroke },
      endExplore: vi.fn(),
      textBoxIds: new IdSequence("t"),
      dropSelection: vi.fn(),
      eraseReset: vi.fn(),
      layout: vi.fn(),
      flashChrome: vi.fn(),
    });
    run(w.surface, "setDocument", replacement);
    run(w.surface, "inkUp", box, {});
    expect(discardStroke).toHaveBeenCalledOnce();
    expect(w.surface.builder).toBeNull();
    expect(w.history.canUndo()).toBe(false);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
    expect(replacement.pages[0].strokes).toEqual([line("s2", 80, 100, 10)]);
  });

  it("keeps concurrent edits and their undo order after a stale rejoin is cancelled", () => {
    const { w, box } = staged();
    w.commit(0, line("s3", 10, 110, 300));
    run(w.surface, "inkCancel", box);
    expect(w.surface.builder).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
    w.history.undo(w.doc);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
    w.history.undo(w.doc);
    expect(ids(w.doc.pages[0])).toEqual(["s1"]);
    w.history.redo(w.doc);
    w.history.redo(w.doc);
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });

  it("rejects a rejoin on shutdown if the host revision changed", () => {
    const { w } = staged();
    Object.assign(w.surface.callbacks as object, { editRevision: () => 1 });
    expect(run(w.surface, "finishPluginPen")).toBe(false);
    expect(w.surface.builder).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
  });

  it("leaves a stroke alone when the pen was off the glass for longer", () => {
    const { w, resume } = lifted(200);
    expect(resume(40, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
  });

  it("leaves a stroke alone when the pen lands away from where it lifted", () => {
    const { w, resume } = lifted();
    expect(resume(80, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
  });

  it("leaves a stroke alone when the pen changed in between", () => {
    const { w, resume } = lifted(10, { color: "#ff0000" });
    expect(resume(40, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2"]);
  });

  it("leaves a stroke alone once anything else was done after it", () => {
    const { w, resume } = lifted();
    w.commit(0, line("s3", 10, 110, 300));
    expect(resume(40, 10)).toBeNull();
    expect(ids(w.doc.pages[0])).toEqual(["s1", "s2", "s3"]);
  });
});

// --- The palm's scroll, undone when the pen lands (2026-09-30) --------------------

describe("undoPalm", () => {
  function scene(undo: State | null, at: { x: number; y: number }, zoom = 1) {
    const calls: string[] = [];
    let position = { ...at };
    const surface = surfaceWith({
      palmUndo: undo,
      userZoom: zoom,
      zoomAnim: { from: 1, to: 2 },
      debug: false,
      diagSums: { palmUndo: 0 },
      scroller: {
        get position() {
          return position;
        },
        setPosition: (x: number, y: number) => {
          position = { x, y };
          calls.push(`setPosition ${x},${y}`);
        },
      },
      applyZoom: (z: number, cx: number, cy: number) => calls.push(`applyZoom ${z} at ${cx},${cy}`),
      syncViewport: () => calls.push("syncViewport"),
    });
    return { surface, calls, position: () => position };
  }

  it("puts the page back where it was when the touch landed", () => {
    const s = scene(
      { t: performance.now(), x: 0, y: 400, zoom: 1, cx: 5, cy: 6 },
      { x: 0, y: 460 },
    );
    run(s.surface, "undoPalm");
    expect(s.calls).toEqual(["setPosition 0,400", "syncViewport"]);
    expect(s.surface.palmUndo).toBeNull();
    expect(s.surface.zoomAnim).toBeNull();
    expect((s.surface.diagSums as { palmUndo: number }).palmUndo).toBe(1);
  });

  it("undoes a palm's pinch too", () => {
    const s = scene(
      { t: performance.now(), x: 0, y: 400, zoom: 1, cx: 5, cy: 6 },
      { x: 0, y: 400 },
      1.3,
    );
    run(s.surface, "undoPalm");
    expect(s.calls).toEqual(["applyZoom 1 at 5,6", "setPosition 0,400", "syncViewport"]);
  });

  it("leaves a long, far scroll alone: that finger was scrolling", () => {
    const s = scene(
      { t: performance.now() - 5000, x: 0, y: 0, zoom: 1, cx: 0, cy: 0 },
      { x: 0, y: 900 },
    );
    run(s.surface, "undoPalm");
    expect(s.calls).toEqual([]);
    expect(s.surface.palmUndo).toBeNull();
  });

  it("does nothing when the page never moved, or there was no gesture", () => {
    const still = scene(
      { t: performance.now(), x: 0, y: 10, zoom: 1, cx: 0, cy: 0 },
      { x: 0, y: 10 },
    );
    run(still.surface, "undoPalm");
    expect(still.calls).toEqual([]);
    const none = scene(null, { x: 0, y: 10 });
    run(none.surface, "undoPalm");
    expect(none.calls).toEqual([]);
  });
});

describe("pens and shortcuts (FineNotes#25)", () => {
  function keySurface(practice: object | null = null) {
    const calls: string[] = [];
    const page = blankPage("p0");
    const surface = surfaceWith({
      toolState: { tool: "pen" },
      practice,
      doc: { pages: [page] },
      pageIndex: 0,
      callbacks: { onSavedPen: (n: number) => calls.push(`savedPen(${n})`) },
      select: (id: string) => calls.push(`select(${id})`),
    });
    return { surface, calls };
  }

  it("hands a number key's saved pen to the host, except in a practice file", () => {
    const { surface, calls } = keySurface();
    run(surface, "runKeyAction", { savedPen: 3 });
    expect(calls).toEqual(["savedPen(3)"]);
    const practice = keySurface({ device: "ipad" });
    run(practice.surface, "runKeyAction", { savedPen: 3 });
    expect(practice.calls).toEqual([]);
  });

  it("selects everything on the page being read with Cmd/Ctrl+A", () => {
    const { surface, calls } = keySurface();
    run(surface, "runKeyAction", "select-all");
    expect(calls).toEqual(["select(p0)"]);
    const practice = keySurface({ device: "ipad" });
    run(practice.surface, "runKeyAction", "select-all");
    expect(practice.calls).toEqual([]);
  });

  function routed(state: State = {}) {
    return surfaceWith({
      surfaceEl: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
      offsetX: 0,
      viewport: { scrollY: 0 },
      baseScale: 1,
      userZoom: 1,
      pageLayout: { boxes: [], width: 100, height: 100, gap: 0 },
      callbacks: {},
      editingTextView: () => null,
      heldText: null,
      stylusMenuUntil: 0,
      penPanning: false,
      ...state,
    });
  }

  const pen = (over: Record<string, unknown> = {}) => ({
    pointerType: "pen",
    button: 0,
    buttons: 1,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    clientX: 50,
    clientY: 50,
    ...over,
  });

  it("moves the page from beside the pages, and draws on them", () => {
    const margin = routed();
    expect(run(margin, "pressRoute", pen())).toBe("pan");
    expect(margin.penPanning).toBe(true);
    const typing = routed({ editingTextView: () => ({}) });
    expect(run(typing, "pressRoute", pen())).toBe("draw");
  });

  it("ignores a barrel set to nothing pressed while hovering, and keeps its menu away", () => {
    const surface = routed({ callbacks: { barrelAction: () => "none" } });
    expect(run(surface, "pressRoute", pen({ button: 2, buttons: 2 }))).toBe("ignore");
    expect(surface.stylusMenuUntil).toBeGreaterThan(0);
  });

  it("lends the eraser or the lasso for one press, never while typing", () => {
    const surface = routed({ practice: null });
    expect(run(surface, "pressOverrideOf", pen({ shiftKey: true }))).toBe("eraser");
    expect(run(surface, "pressOverrideOf", pen({ ctrlKey: true }))).toBe("select");
    expect(run(surface, "pressOverrideOf", pen({ altKey: true }))).toBe("zoom");
    expect(run(surface, "pressOverrideOf", pen())).toBeNull();
    const practice = routed({ practice: { device: "ipad" } });
    expect(run(practice, "pressOverrideOf", pen({ ctrlKey: true }))).toBeNull();
    const typing = routed({ editingTextView: () => ({}) });
    expect(run(typing, "pressOverrideOf", pen({ shiftKey: true }))).toBeNull();
  });

  it("runs a lent tool's gesture and does not count it as a use of the tool in hand", () => {
    const calls: string[] = [];
    const gesture = { up: () => calls.push("up"), cancel: () => calls.push("cancel") };
    const surface = surfaceWith({
      toolState: { tool: "pen" },
      pressTool: "eraser",
      gestureOf: (tool: string) => {
        calls.push(`gesture(${tool})`);
        return gesture;
      },
      deferToolUse: () => calls.push("defer"),
    });
    expect(run(surface, "gestureTool")).toBe("eraser");
    run(surface, "finishToolGesture", {}, { x: 0, y: 0 });
    expect(calls).toEqual(["gesture(eraser)", "up"]);
    expect(surface.pressTool).toBeNull();
    expect(run(surface, "gestureTool")).toBe("pen");
    run(surface, "finishToolGesture", {}, { x: 0, y: 0 });
    expect(calls.slice(2)).toEqual(["gesture(pen)", "up", "defer"]);
  });

  it("zooms with an Alt-drag about where the pen came down, within the limits", () => {
    const applyZoom = vi.fn((zoom: number) => {
      surface.userZoom = zoom;
    });
    const surface = routed({
      minZoom: 0.5,
      zoomAnim: null,
      zoomDrag: null,
      direction: "vertical",
      applyZoom,
      snapRowAfterZoom: false,
      settleRowAfterZoom: vi.fn(),
      requestFrame: vi.fn(),
    });
    run(surface, "startZoomDrag", { x: 40, y: 300 });
    expect(surface.zoomDrag).toEqual({ from: 1, x: 40, y: 300 });
    run(surface, "moveZoomDrag", { x: 40, y: 150 });
    expect(applyZoom).toHaveBeenLastCalledWith(2, 40, 300);
    expect(run(surface, "endZoomDrag")).toBe(true);
    expect(surface.zoomDrag).toBeNull();
    expect(run(surface, "endZoomDrag")).toBe(false);
  });

  it("shows the crosshair for the pens only, and only when it is picked", () => {
    const classes = new Map<string, boolean>();
    const surface = surfaceWith({
      toolState: { tool: "pen" },
      surfaceEl: {
        toggleClass: (name: string, on: boolean) => classes.set(name, on),
        removeClass: (name: string) => classes.set(name, false),
      },
    });
    run(surface, "setPenCursor", "crosshair");
    expect(classes.get("is-pen-cursor")).toBe(true);
    expect(classes.get("is-ink-cursor")).toBe(false);
    (surface.toolState as { tool: string }).tool = "eraser";
    run(surface, "syncPenCursor");
    expect(classes.get("is-pen-cursor")).toBe(false);
    (surface.toolState as { tool: string }).tool = "laser";
    run(surface, "syncPenCursor");
    expect(classes.get("is-laser")).toBe(true);
    run(surface, "setPenCursor", "arrow");
    expect(classes.get("is-pen-cursor")).toBe(false);
    expect(classes.get("is-ink-cursor")).toBe(false);
  });

  describe("the ink cursor (FineNotes#27)", () => {
    function inkSurface(state: State = {}) {
      const classes = new Map<string, boolean>();
      const props: Array<Record<string, string>> = [];
      const surface = surfaceWith({
        toolState: { tool: "pen", penType: "ball", color: "#2563eb", size: 4 },
        doc: { pages: [{ backdrop: { kind: "blank" } }] },
        pageIndex: 0,
        paper: { night: false, paper: "#ffffff" },
        baseScale: 2,
        userZoom: 1,
        pinch: null,
        renderer: { highlighterAlpha: 0.4 },
        surfaceEl: {
          toggleClass: (name: string, on: boolean) => classes.set(name, on),
          removeClass: (name: string) => classes.set(name, false),
          setCssProps: (p: Record<string, string>) => props.push(p),
        },
        ...state,
      });
      return { surface, classes, props };
    }

    it("sets the pen's own cursor and its drawing dot as properties", () => {
      const { surface, classes, props } = inkSurface();
      run(surface, "setPenCursor", "ink");
      expect(classes.get("is-ink-cursor")).toBe(true);
      expect(classes.get("is-pen-cursor")).toBe(false);
      expect(props).toHaveLength(1);
      const hover = props[0]["--finenotes-x-pen-cursor"];
      const down = props[0]["--finenotes-x-pen-cursor-drawing"];
      expect(hover).toMatch(/^url\("data:image\/svg\+xml,.*"\) \d+ \d+, crosshair$/);
      expect(decodeURIComponent(hover)).toContain("fill='#2563eb'");
      expect(decodeURIComponent(down)).toContain("r='1'");
    });

    it("draws again only when the tool, colour, width or zoom changes it", () => {
      const { surface, props } = inkSurface();
      run(surface, "setPenCursor", "ink");
      run(surface, "refreshPenCursor");
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(1);
      (surface.toolState as { color: string }).color = "#e03131";
      run(surface, "refreshPenCursor");
      expect(props).toHaveLength(2);
      surface.userZoom = 3;
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(3);
      // Not mid-pinch: the cursor is drawn once the pinch ends.
      surface.pinch = { raw: 4, centerX: 0, centerY: 0 };
      surface.userZoom = 4;
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(3);
      surface.pinch = null;
      run(surface, "syncInkCursor");
      expect(props).toHaveLength(4);
      (surface.toolState as { tool: string }).tool = "laser";
      run(surface, "syncPenCursor");
      expect(props).toHaveLength(5);
      expect(decodeURIComponent(props[4]["--finenotes-x-pen-cursor"])).toContain("#ff3b30");
    });

    it("shows the ink as a dark page shows it", () => {
      const { surface, props } = inkSurface({
        toolState: { tool: "pen", penType: "ball", color: "#1a1a1a", size: 4 },
        paper: { night: true, paper: "#383838", keepPdf: false },
      });
      run(surface, "setPenCursor", "ink");
      const svg = decodeURIComponent(props[0]["--finenotes-x-pen-cursor"]);
      expect(svg).not.toContain("fill='#1a1a1a'");
    });

    it("draws nothing for the eraser, nor with another style", () => {
      const eraser = inkSurface({ toolState: { tool: "eraser" } });
      run(eraser.surface, "setPenCursor", "ink");
      expect(eraser.classes.get("is-ink-cursor")).toBe(false);
      expect(eraser.props).toHaveLength(0);
      const crosshair = inkSurface();
      run(crosshair.surface, "setPenCursor", "crosshair");
      expect(crosshair.props).toHaveLength(0);
    });

    it("marks the page while the pen is down, with the ink cursor only", () => {
      const { surface, classes } = inkSurface();
      run(surface, "setPenCursor", "ink");
      run(surface, "markDrawing", true);
      expect(classes.get("is-drawing")).toBe(true);
      run(surface, "markDrawing", false);
      expect(classes.get("is-drawing")).toBe(false);
      run(surface, "markDrawing", true);
      run(surface, "setPenCursor", "arrow");
      expect(classes.get("is-drawing")).toBe(false);
      run(surface, "markDrawing", true);
      expect(classes.get("is-drawing")).toBe(false);
    });
  });
});

describe("ink pressure", () => {
  it("draws the pages' ink by the pressure setting, not by the pen in hand", () => {
    const frames: string[] = [];
    const s = surfaceWith({
      toolState: { pressureEnabled: true },
      inkPressure: true,
      tilesPressure: true,
      requestFrame: () => frames.push("frame"),
    });
    // Picking the ball pen: new strokes record no pressure; the ink already
    // on the page is not redrawn.
    run(s, "setPressure", false);
    expect(s.toolState).toEqual({ pressureEnabled: false });
    expect(s.inkPressure).toBe(true);
    expect(frames).toEqual([]);
    // The setting switched off: every stroke is traced again, evenly.
    run(s, "setInkPressure", false);
    expect(s.inkPressure).toBe(false);
    expect(frames).toEqual(["frame"]);
    run(s, "setInkPressure", false);
    expect(frames).toEqual(["frame"]);
  });
});

describe("rulers intercept page input", () => {
  it("uses arrows to change pages along the notebook axis and pan across it", () => {
    const nextPage = vi.fn();
    const previousPage = vi.fn();
    const glideTo = vi.fn();
    const s = surfaceWith({
      direction: "vertical",
      cssH: 800,
      surfaceEl: { clientWidth: 600 },
      scroller: { position: { x: 10, y: 20 }, glideTo },
      nextPage,
      previousPage,
      requestFrame: vi.fn(),
    });
    run(s, "scrollWithArrows", "down");
    run(s, "scrollWithArrows", "up");
    expect(nextPage).toHaveBeenCalledOnce();
    expect(previousPage).toHaveBeenCalledOnce();
    run(s, "scrollWithArrows", "right");
    expect(glideTo).toHaveBeenLastCalledWith(430, 20, expect.any(Number), expect.any(Number));
    s.direction = "horizontal";
    run(s, "scrollWithArrows", "right");
    expect(nextPage).toHaveBeenCalledTimes(2);
    run(s, "scrollWithArrows", "up");
    expect(glideTo).toHaveBeenLastCalledWith(10, -540, expect.any(Number), expect.any(Number));
  });

  function pane() {
    const move = vi.fn();
    const finish = vi.fn();
    const down = vi.fn();
    const moveBy = vi.fn();
    const surface = surfaceWith({
      callbacks: {
        onPen: vi.fn(),
        onDrawingStart: vi.fn(),
        rulerPointer: rulerPointerRoute,
        rulerMove: rulerPointerMove,
        rulerFinish: rulerPointerFinish,
        rulerTouch,
      },
      toolState: { tool: "pen" },
      activePage: { id: "page" },
      rulerPointerDrag: null,
      rulerGuide: null,
      rulerInkBlocked: false,
      lastInkSample: null,
      zoomDrag: null,
      toClient: (sample: unknown) => sample,
      pressOverrideOf: () => null,
      ruledSample: (sample: unknown) => sample,
      ruler: {
        visible: true,
        configuration: { scale: 1 },
        transformBy: vi.fn(),
        hit: (x: number) => x >= 0 && x <= 100,
        guideAt: () => null,
        crossesMaterial: (from: { x: number }, to: { x: number }) => from.x < 0 && to.x > 100,
        moveBy,
      },
      markDrawing: vi.fn(),
      penDown: down,
      gestureTool: () => "pen",
      gestureOf: () => ({ move }),
      finishToolGesture: finish,
      endZoomDrag: () => false,
      finishCellTap: () => false,
      finishTextDismiss: () => false,
    });
    return { surface, move, finish, down, moveBy };
  }

  it("drags the whole body instead of starting ink, including pen input", () => {
    const p = pane();
    run(p.surface, "startPointer", { x: 20, y: 20 }, {});
    run(p.surface, "movePointer", [{ x: 30, y: 40 }]);
    run(p.surface, "endPointer", { x: 30, y: 40 });
    expect(p.moveBy).toHaveBeenCalledWith(10, 20);
    expect(p.down).not.toHaveBeenCalled();
    expect(
      (p.surface.callbacks as { onDrawingStart: ReturnType<typeof vi.fn> }).onDrawingStart,
    ).not.toHaveBeenCalled();
    expect(p.move).not.toHaveBeenCalled();
    expect(p.finish).not.toHaveBeenCalled();
    expect(p.surface.rulerPointerDrag).toBeNull();
  });

  it("continues a ruler pinch after its focus moves outside the instrument", () => {
    const p = pane();
    p.surface.rulerDrag = null;
    p.surface.rulerPinch = false;
    p.surface.pinch = {};
    expect(run(p.surface, "startRulerTouch", "pan", 20, 20)).toBe(true);
    expect(run(p.surface, "startRulerTouch", "pinch", 150, 20)).toBe(true);
    expect(p.surface.rulerPinch).toBe(true);
    expect(p.surface.pinch).toBeNull();
    expect(run(p.surface, "startRulerTouch", "pan", 150, 20)).toBe(true);
    run(p.surface, "cancelPluginRulerPointer");
    expect(p.surface.rulerTouchCancelled).toBe(true);
  });

  it("moves and transforms the instrument through the plugin and expires jobs", () => {
    const p = pane();
    const save = vi.fn();
    let retained!: RulerTouchJob;
    const callbacks = p.surface.callbacks as {
      rulerTouch: (job: RulerTouchJob) => void;
      onRulerSettingsChange?: (settings: unknown) => void;
    };
    callbacks.onRulerSettingsChange = save;
    callbacks.rulerTouch = (job) => {
      retained = job;
      rulerTouch(job);
    };
    p.surface.rulerDrag = { x: 20, y: 20 };
    p.surface.rulerPinch = true;
    p.surface.rulerTouchCancelled = false;
    run(p.surface, "routeRulerTouch", "pan", 30, 40);
    expect(p.moveBy).toHaveBeenCalledWith(10, 20);
    retained.pan();
    expect(p.moveBy).toHaveBeenCalledOnce();
    run(p.surface, "routeRulerTouch", "pinch", 0, 0, 1.2, 15);
    expect(
      (p.surface.ruler as { transformBy: ReturnType<typeof vi.fn> }).transformBy,
    ).toHaveBeenCalledWith(1.2, 15, { x: 30, y: 40 });
    run(p.surface, "routeRulerTouch", "end");
    expect(save).toHaveBeenCalledWith({ scale: 1 });
    retained.saveSettings();
    expect(save).toHaveBeenCalledOnce();
  });

  it("persists a partial pinch once when the ruler plugin stops", () => {
    const p = pane();
    const save = vi.fn();
    (
      p.surface.callbacks as { onRulerSettingsChange?: (settings: unknown) => void }
    ).onRulerSettingsChange = save;
    p.surface.rulerDrag = { x: 20, y: 20 };
    p.surface.rulerPinch = true;
    run(p.surface, "cancelPluginRulerPointer");
    run(p.surface, "cancelPluginRulerPointer");
    expect(save).toHaveBeenCalledOnce();
    expect(p.surface.rulerPinch).toBe(false);
    expect(p.surface.rulerTouchCancelled).toBe(true);
  });

  it("does not start ruler touch when the scoped plugin is unavailable", () => {
    const p = pane();
    p.surface.rulerDrag = null;
    p.surface.rulerPinch = false;
    p.surface.callbacks = { rulerPointer: () => "free" };
    expect(run(p.surface, "startRulerTouch", "pan", 20, 20)).toBe(false);
    expect(p.surface.rulerDrag).toBeNull();
    expect(run(p.surface, "startRulerTouch", "pinch", 20, 20)).toBe(false);
    expect(p.surface.rulerPinch).toBe(false);
  });

  it("expires retained ruler-drag operations after each move", () => {
    const p = pane();
    let retained!: RulerMoveJob;
    const callbacks = p.surface.callbacks as { rulerMove: (job: RulerMoveJob) => void };
    callbacks.rulerMove = (job) => {
      retained = job;
      rulerPointerMove(job);
    };
    run(p.surface, "startPointer", { x: 20, y: 20 }, {});
    run(p.surface, "movePointer", [{ x: 30, y: 40 }]);
    expect(p.moveBy).toHaveBeenCalledWith(10, 20);
    retained.dragRuler();
    expect(p.moveBy).toHaveBeenCalledOnce();
  });

  it("discards an interrupted ruler drag without starting ink", () => {
    const p = pane();
    run(p.surface, "startPointer", { x: 20, y: 20 }, {});
    run(p.surface, "cancelPluginRulerPointer");
    run(p.surface, "movePointer", [{ x: 30, y: 40 }]);
    run(p.surface, "endPointer", { x: 30, y: 40 });
    expect(p.moveBy).not.toHaveBeenCalled();
    expect(p.down).not.toHaveBeenCalled();
    expect(p.finish).not.toHaveBeenCalled();
    expect(p.surface.rulerInkBlocked).toBe(false);
  });

  it("preserves an active guided stroke when the plugin stops", () => {
    const p = pane();
    const guide = {};
    p.surface.rulerGuide = guide;
    run(p.surface, "cancelPluginRulerPointer");
    expect(p.surface.rulerGuide).toBe(guide);
    expect(p.surface.rulerInkBlocked).toBe(false);
  });

  it("stops ink before it enters the ruler, without joining it across the body", () => {
    const p = pane();
    run(p.surface, "startPointer", { x: -20, y: 10 }, {});
    expect(
      (p.surface.callbacks as { onDrawingStart: ReturnType<typeof vi.fn> }).onDrawingStart,
    ).toHaveBeenCalledOnce();
    run(p.surface, "movePointer", [
      { x: -5, y: 10 },
      { x: 10, y: 10 },
      { x: 120, y: 10 },
    ]);
    expect(p.move).toHaveBeenCalledWith(p.surface.activePage, [{ x: -5, y: 10 }]);
    expect(p.finish).toHaveBeenCalledWith(p.surface.activePage, { x: -5, y: 10 });
    run(p.surface, "movePointer", [{ x: 150, y: 10 }]);
    run(p.surface, "endPointer", { x: 150, y: 10 });
    expect(p.move).toHaveBeenCalledOnce();
    expect(p.finish).toHaveBeenCalledOnce();
  });

  it("skips ruler move work while the instrument is hidden", () => {
    const p = pane();
    const rulerMove = vi.fn();
    p.surface.callbacks = {
      onPen: vi.fn(),
      onDrawingStart: vi.fn(),
      rulerPointer: rulerPointerRoute,
      rulerMove,
    };
    (p.surface.ruler as { visible: boolean }).visible = false;
    run(p.surface, "startPointer", { x: -20, y: 10 }, {});
    run(p.surface, "movePointer", [{ x: -10, y: 10 }]);
    expect(rulerMove).not.toHaveBeenCalled();
    expect(p.move).toHaveBeenCalledOnce();
  });

  it("expires a retained obstruction job after the move returns", () => {
    const p = pane();
    let retained!: RulerMoveJob;
    p.surface.callbacks = {
      onPen: vi.fn(),
      onDrawingStart: vi.fn(),
      rulerPointer: rulerPointerRoute,
      rulerMove: (job: RulerMoveJob) => {
        retained = job;
        expect(job.findObstruction()).toBe(0);
      },
    };
    run(p.surface, "startPointer", { x: -20, y: 10 }, {});
    run(p.surface, "movePointer", [{ x: 10, y: 10 }]);
    expect(retained.findObstruction()).toBe(-1);
    retained.stopBefore(0);
    expect(p.finish).not.toHaveBeenCalled();
  });

  it("does not check the instrument for a guided or zooming stroke", () => {
    const findObstruction = vi.fn(() => 0);
    const stopBefore = vi.fn();
    const dragRuler = vi.fn();
    rulerPointerMove({
      dragging: false,
      guided: true,
      zooming: false,
      dragRuler,
      findObstruction,
      stopBefore,
    });
    rulerPointerMove({
      dragging: false,
      guided: false,
      zooming: true,
      dragRuler,
      findObstruction,
      stopBefore,
    });
    expect(findObstruction).not.toHaveBeenCalled();
    expect(stopBefore).not.toHaveBeenCalled();
  });

  it("ends at the last safe point if the release crosses the ruler", () => {
    const p = pane();
    run(p.surface, "startPointer", { x: -20, y: 10 }, {});
    run(p.surface, "endPointer", { x: 120, y: 10 });
    expect(p.finish).toHaveBeenCalledWith(p.surface.activePage, { x: -20, y: 10 });
  });

  it("expires the release job after the pointer ends", () => {
    const p = pane();
    let retained!: RulerFinishJob;
    const callbacks = p.surface.callbacks as { rulerFinish: (job: RulerFinishJob) => void };
    callbacks.rulerFinish = (job) => {
      retained = job;
      expect(job.obstructed()).toBe(true);
    };
    run(p.surface, "startPointer", { x: -20, y: 10 }, {});
    run(p.surface, "endPointer", { x: 120, y: 10 });
    expect(p.finish).toHaveBeenCalledWith(p.surface.activePage, { x: 120, y: 10 });
    expect(retained.obstructed()).toBe(false);
    retained.useLast();
    expect(p.finish).toHaveBeenCalledOnce();
  });

  it("blocks a fast crossing even when both samples lie outside the body", () => {
    const p = pane();
    run(p.surface, "startPointer", { x: -20, y: 10 }, {});
    run(p.surface, "movePointer", [{ x: 120, y: 10 }]);
    expect(p.move).not.toHaveBeenCalled();
    expect(p.finish).toHaveBeenCalledWith(p.surface.activePage, { x: -20, y: 10 });
  });
});

describe("toolbar Paste and ink locks", () => {
  function pasteFixture() {
    const original = line("s1", 10, 20, 10);
    const w = ink(documentOf(page("p1", [original])));
    const dropSelection = vi.fn();
    const changed = vi.fn();
    const select = vi.fn();
    Object.assign(w.surface, {
      pageLayout: { boxes: [boxOf(w.doc, 0)] },
      visibleRegion: () => ({ minX: 0, minY: 0, maxX: 200, maxY: 200 }),
      dropSelection,
      changed,
      select,
      syncTextBoxes: vi.fn(),
      textBoxIds: new IdSequence("t"),
    });
    vi.spyOn(InkClipboard.prototype, "content", "get").mockReturnValue({
      elements: { strokes: [original], images: [], textBoxes: [] },
      bounds: { minX: 10, minY: 10, maxX: 20, maxY: 10 },
    });
    vi.spyOn(InkClipboard.prototype, "canPaste").mockReturnValue(true);
    return { w, dropSelection, changed, select };
  }

  it.each(["plugin", "shared"] as const)(
    "cascades an internal paste and records one undo step through the %s route",
    (route) => {
      const { w, changed } = pasteFixture();
      const handler = vi.fn(route === "plugin" ? pasteSelection : () => undefined);
      w.surface.callbacks = { selectionPaste: handler };
      expect(run(w.surface, "paste", { pageId: "p1" })).toBe(true);
      expect(handler).toHaveBeenCalledOnce();
      const pasted = w.doc.pages[0].strokes[1];
      expect(pasted.pts.slice(0, 2)).toEqual([34, 34]);
      expect(pasted.id).toBe("s2");
      expect(changed).toHaveBeenCalledExactlyOnceWith(["p1"]);
      w.history.undo(w.doc);
      expect(ids(w.doc.pages[0])).toEqual(["s1"]);
      w.history.redo(w.doc);
      expect(w.doc.pages[0].strokes[1]).toEqual(pasted);
    },
  );

  it("rejects a staged placement when a plugin rebinds the page and expires the job", () => {
    const { w, changed } = pasteFixture();
    let retained!: SelectionPasteJob;
    const replacement = page("p1", []);
    w.surface.callbacks = {
      selectionPaste: (job: SelectionPasteJob) => {
        retained = job;
        expect(job.place(Number.NaN, 0)).toBe(false);
        expect(job.place(12, 12)).toBe(true);
        expect(job.place(1, 1)).toBe(false);
        w.doc.pages[0] = replacement;
        return true;
      },
    };
    expect(run(w.surface, "paste", { pageId: "p1" })).toBe(false);
    expect(retained.current).toBe(false);
    expect(retained.place(0, 0)).toBe(false);
    expect(replacement.strokes).toEqual([]);
    expect(changed).not.toHaveBeenCalled();
    expect(w.history.canUndo()).toBe(false);
  });

  it.each(["active", "replacement", "closed"])(
    "handles a clipboard read while the surface is %s",
    async (change) => {
      let finish!: (text: string) => void;
      vi.spyOn(pasteChoice, "systemClipboardIsNewer").mockReturnValue(true);
      vi.spyOn(systemClipboard, "canReadSystemClipboard").mockReturnValue(true);
      vi.spyOn(systemClipboard, "readSystemClipboard").mockReturnValue(
        new Promise((resolve) => {
          finish = (text) => resolve({ kind: "text", text });
        }),
      );
      const addPastedText = vi.fn();
      const surface = surfaceWith({
        doc: { pages: [{ id: "p1" }] },
        renderer: {},
        callbacks: {},
        imagesShown: true,
        practice: false,
        addPastedText,
      });
      run(surface, "pasteHere", "p1", { x: 1, y: 2 });
      if (change === "replacement") surface.doc = { pages: [{ id: "p1" }] };
      if (change === "closed") surface.renderer = null;
      finish("clipboard text");
      await Promise.resolve();
      if (change === "active")
        expect(addPastedText).toHaveBeenCalledWith(0, { x: 1, y: 2 }, "clipboard text");
      else expect(addPastedText).not.toHaveBeenCalled();
    },
  );

  it("does not paste a keyboard fallback into a replacement document", () => {
    let callback!: () => void;
    vi.stubGlobal("window", {
      clearTimeout: vi.fn(),
      setTimeout: (fn: () => void) => {
        callback = fn;
        return 1;
      },
    });
    const pasteFineNotes = vi.fn();
    const surface = surfaceWith({ doc: {}, pasteFineNotes, cropping: false });
    run(surface, "clipboardKey", { key: "v" });
    surface.doc = {};
    callback();
    expect(pasteFineNotes).not.toHaveBeenCalled();
  });

  it("pastes at the centre of the visible page and respects note protection", () => {
    const pasteHere = vi.fn();
    const isLocked = vi.fn(() => false);
    const surface = surfaceWith({
      pageIndex: 2,
      callbacks: { isLocked },
      pageAt: () => ({ id: "p3" }),
      visibleRegion: () => ({ minX: 100, minY: 200, maxX: 300, maxY: 600 }),
      pasteHere,
    });
    run(surface, "pasteFromClipboard");
    expect(pasteHere).toHaveBeenCalledWith("p3", { x: 200, y: 400 });
    isLocked.mockReturnValue(true);
    run(surface, "pasteFromClipboard");
    expect(pasteHere).toHaveBeenCalledTimes(1);
  });

  it("pastes the newest Smart Clip from the FineNotes store", () => {
    storeSmartClip(new Blob(["png"], { type: "image/png" }));
    const onPasteImage = vi.fn();
    const surface = surfaceWith({
      imagesShown: true,
      practice: false,
      pageIndex: 0,
      doc: { pages: [{ id: "p1" }] },
      pageAt: () => ({ id: "p1" }),
      callbacks: { onPasteImage },
    });

    expect(run(surface, "pasteFineNotes", { pageId: "p1", at: { x: 20, y: 30 } })).toBe(true);
    expect(onPasteImage).toHaveBeenCalledWith(expect.any(File), {
      pageIndex: 0,
      x: 20,
      y: 30,
    });
  });

  it("does not erase protected fragments through linked whole-stroke erasure", () => {
    const p = page("p1", [line("s1", 0, 10, 0), { ...line("s2", 4, 6, 0), locked: true }]);
    p.links = [{ id: "link1", strokes: ["s1", "s2"], target: "Example" }];
    const surface = surfaceWith({
      eraseIds: new Set(),
      eraseDirty: new Set(),
      erasePieces: new Map(),
    });
    run(surface, "markWhole", p, "s1");
    expect([...(surface.eraseIds as Set<string>)]).toEqual(["s1"]);
  });
});

describe("fit current page", () => {
  it.each([
    { width: 1200, height: 600, paneWidth: 600, paneHeight: 800, zoom: 0.5 },
    { width: 600, height: 1200, paneWidth: 800, paneHeight: 600, zoom: 0.5 },
  ])(
    "fits and centers a $width by $height page",
    ({ width, height, paneWidth, paneHeight, zoom }) => {
      const setPosition = vi.fn();
      const surface = surfaceWith({
        pageIndex: 0,
        baseScale: 1,
        userZoom: 1,
        minZoom: 0.1,
        cssW: paneWidth,
        cssH: paneHeight,
        pageAt: () => ({ geometry: { width, height } }),
        pageLayout: { boxes: [{ x: 20, y: 40, width, height }] },
        layout: vi.fn(),
        ensurePaperSize: vi.fn(),
        syncRowGap: vi.fn(),
        syncViewport: vi.fn(),
        flashChrome: vi.fn(),
        requestFrame: vi.fn(),
        scroller: { setPosition },
      });
      run(surface, "fitCurrentPage");
      expect(surface.userZoom).toBeCloseTo(zoom);
      expect(setPosition).toHaveBeenCalledWith(
        (20 + width / 2) * zoom - paneWidth / 2,
        (40 + height / 2) * zoom - paneHeight / 2,
      );
    },
  );
});

describe("pen gesture policy", () => {
  it("re-arms a moving hold without calling the plugin until recognition", () => {
    const policy = vi.fn(() => true);
    let timeout!: () => void;
    vi.stubGlobal("window", {
      setTimeout: (run: () => void) => {
        timeout = run;
        return 1;
      },
      clearTimeout: vi.fn(),
    });
    const points = vi.fn(() => inkFrom(rectangle(100, 100, 400, 260), 52));
    const scheduleWet = vi.fn();
    const surface = surfaceWith({
      toolState: { tool: "pen", shapeSnapEnabled: true },
      callbacks: { penGesturePolicy: policy },
      holdAnchor: null,
      holdTimer: 0,
      userZoom: 1,
      atFitZoom: (px: number) => px,
      builder: { points },
      scheduleWet,
    });
    run(surface, "restartHold", { x: 100, y: 100 });
    for (let x = 120; x < 220; x += 20) run(surface, "trackHold", { x, y: 100 });
    expect(policy).toHaveBeenCalledExactlyOnceWith({
      kind: "hold-shape",
      enabled: true,
      practice: false,
    });
    timeout();
    expect(points).toHaveBeenCalledOnce();
    expect(surface.snap).toMatchObject({ kind: "rect", from: { x: 200, y: 100 } });
    expect(scheduleWet).toHaveBeenCalledOnce();
    expect(policy).toHaveBeenCalledTimes(2);
  });

  it("does not run the recognizer after the pen plugin declines a pending hold", () => {
    const policy = vi.fn(() => false);
    const points = vi.fn();
    const scheduleWet = vi.fn();
    const surface = surfaceWith({
      toolState: { tool: "highlighter", shapeSnapEnabled: true },
      holdAnchor: { x: 100, y: 100 },
      callbacks: { penGesturePolicy: policy },
      builder: { points },
      scheduleWet,
    });
    run(surface, "snapHeldStroke");
    expect(points).not.toHaveBeenCalled();
    expect(scheduleWet).not.toHaveBeenCalled();
  });

  it("asks the pen plugin about shape recognition on lift and recognized lines", () => {
    const decide = vi.fn(() => false);
    const state = { tool: "pen", penAutoShape: true };
    const surface = surfaceWith({
      toolState: state,
      practice: null,
      callbacks: { penGesturePolicy: decide },
    });
    expect(run(surface, "snapOnLift")).toBe(false);
    expect(decide).toHaveBeenCalledWith({ kind: "auto-shape", enabled: true, practice: false });
    expect(run(surface, "acceptRecognizedShape", "line")).toBe(false);
    expect(run(surface, "acceptRecognizedShape", "circle")).toBe(true);
    expect(decide).toHaveBeenCalledTimes(2);
    state.tool = "shape";
    expect(run(surface, "holdToSnapEnabled")).toBe(false);
    expect(run(surface, "snapOnLift")).toBe(false);
    expect(run(surface, "allowPenGesture", "scribble", false)).toBe(false);
    expect(decide).toHaveBeenCalledTimes(2);
    expect(run(surface, "allowPenGesture", "circle", true)).toBe(false);
    expect(decide).toHaveBeenLastCalledWith({ kind: "circle", enabled: true, practice: false });
  });

  it("lets the plugin decline highlighter straightening", () => {
    const decide = vi.fn(() => false);
    const surface = surfaceWith({
      practice: null,
      callbacks: { penGesturePolicy: decide, straightenHighlighter: () => true },
      atFitZoom: (value: number) => value,
    });
    expect(run(surface, "highlightLine", "highlighter", [0, 0, 0.5, 100, 0, 0.5])).toBeNull();
    expect(decide).toHaveBeenCalledWith({
      kind: "highlighter-straighten",
      enabled: true,
      practice: false,
    });
  });
});
