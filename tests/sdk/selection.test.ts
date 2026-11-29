import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { EditingActionsRegistry } from "../../src/plugin-host/editing-actions";
import { PluginHost } from "../../src/plugin-host/host";
import type { PluginSession } from "../../src/plugin-host/host";
import { Scope } from "../../src/plugin-host/scope";
import { selectionProvider } from "../../src/plugin-host/selection";
import { nativeToolProvider } from "../../src/plugin-host/native-tools";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import {
  finishSelection,
  collectSelection,
  editSelection,
  transformSelection,
  commitSelection,
  copySelection,
  pasteSelection,
  moveSelection,
  selectionPlugin,
  startSelection,
  tapSelection,
} from "../../src/plugins/selection";
import type {
  Control,
  EditingState,
  PluginDefinition,
  SelectionMode,
  SelectionGestureJob,
  SelectionFinishJob,
  SelectionStartContext,
  SelectionStartDecision,
  SelectionMoveJob,
  SelectionTapJob,
  SelectionCollectJob,
  SelectionEditJob,
  SelectionTransformJob,
  SelectionCommitJob,
  SelectionCopyJob,
  SelectionPasteJob,
  SelectionService,
  NativeToolService,
  ViewContext,
} from "../../src/sdk";

it.each(["rotate", "scale", "translate"] as const)(
  "commits the %s transform only when valid",
  (kind) => {
    const calls: string[] = [];
    const job: SelectionCommitJob = {
      current: true,
      kind,
      commit: true,
      changed: true,
      pageExists: true,
      rotate: () => calls.push("rotate"),
      scale: () => calls.push("scale"),
      translate: () => calls.push("translate"),
    };
    commitSelection(job);
    expect(calls).toEqual([kind]);
    calls.length = 0;
    commitSelection({ ...job, changed: false });
    commitSelection({ ...job, pageExists: false });
    commitSelection({ ...job, current: false });
    expect(calls).toEqual([]);
  },
);

it.each(["rotate", "scale", "translate"] as const)("sequences a %s preview once", (kind) => {
  const calls: string[] = [];
  const job: SelectionTransformJob = {
    current: true,
    kind,
    lifted: false,
    rotate: () => calls.push("rotate"),
    scale: () => calls.push("scale"),
    translate: () => calls.push("translate"),
    lift: () => calls.push("lift"),
    paint: () => calls.push("paint"),
  };
  transformSelection(job);
  expect(calls).toEqual([kind, "lift", "paint"]);
});

it("copies before a cut and stops if copying fails or the view expires", () => {
  const calls: string[] = [];
  let active = true;
  let copyResult = true;
  const job: SelectionEditJob = {
    get current() {
      return active;
    },
    action: "cut",
    copy: () => {
      calls.push("copy");
      return copyResult;
    },
    remove: () => {
      calls.push("remove");
      return true;
    },
    taken: () => calls.push("taken"),
  };
  editSelection(job);
  expect(calls).toEqual(["copy", "remove", "taken"]);
  calls.length = 0;
  copyResult = false;
  editSelection(job);
  expect(calls).toEqual(["copy"]);
  active = false;
  calls.length = 0;
  editSelection(job);
  expect(calls).toEqual([]);
});

it("collects only enabled selection kinds and stops when the view expires", () => {
  let active = true;
  const collected: string[] = [];
  const finish = vi.fn();
  const job: SelectionCollectJob = {
    get current() {
      return active;
    },
    filter: {
      handwriting: true,
      shapes: false,
      arrows: false,
      images: false,
      textBoxes: true,
      tables: true,
      graphs: true,
    },
    collect: (kind) => {
      collected.push(kind);
      if (kind === "tables") active = false;
    },
    finish,
  };
  collectSelection(job);
  expect(collected).toEqual(["strokes", "textBoxes", "tables"]);
  expect(finish).not.toHaveBeenCalled();
});

it.each(["parkedText", "heldText", "text", "stroke", "graph", "table", "image"] as const)(
  "tries tap targets in order and stops at %s",
  (target) => {
    const calls: string[] = [];
    const attempt = (name: string) => () => {
      calls.push(name);
      return name === target;
    };
    const job: SelectionTapJob = {
      current: true,
      parkedText: attempt("parkedText"),
      heldText: attempt("heldText"),
      prepare: () => {
        calls.push("prepare");
        return true;
      },
      text: attempt("text"),
      stroke: attempt("stroke"),
      graph: attempt("graph"),
      table: attempt("table"),
      image: attempt("image"),
    };
    tapSelection(job);
    const order = [
      "parkedText",
      "heldText",
      "prepare",
      "text",
      "stroke",
      "graph",
      "table",
      "image",
    ];
    expect(calls).toEqual(order.slice(0, order.indexOf(target) + 1));
  },
);

it.each([
  [{ mode: "freehand", moved: true }, ["stop", "points", "update", "lasso"]],
  [{ mode: "single" }, ["update"]],
  [{ hasSpace: true }, ["update", "space"]],
  [{ smartClip: true }, ["update", "clip"]],
  [{}, ["update", "lasso"]],
  [{ held: true }, []],
  [{ current: false }, []],
] as const)("sequences the existing lasso move for %o", (override, expected) => {
  const calls: string[] = [];
  const job: SelectionMoveJob = {
    current: true,
    mode: "rect",
    held: false,
    moved: false,
    hasSpace: false,
    smartClip: false,
    stopPress: () => calls.push("stop"),
    addPoints: () => calls.push("points"),
    updatePoint: () => calls.push("update"),
    dragSpace: () => calls.push("space"),
    previewClip: () => calls.push("clip"),
    previewLasso: () => calls.push("lasso"),
    ...override,
  };
  moveSelection(job);
  expect(calls).toEqual(expected);
});

it.each([
  [{ requested: "freehand" }, { mode: "freehand", useSpace: false, warnNoLines: false }],
  [
    { requested: "lines", forcedRectangle: true },
    { mode: "rect", useSpace: false, warnNoLines: false },
  ],
  [{ requested: "lines" }, { mode: "rect", useSpace: false, warnNoLines: true }],
  [
    { requested: "lines", hasLines: true },
    { mode: "rect", useSpace: false, warnNoLines: false },
  ],
  [
    { requested: "lines", hasLines: true, hasLine: true },
    { mode: "lines", useSpace: false, warnNoLines: false },
  ],
  [
    { requested: "lines", hasLines: true, hasSpaceTarget: true },
    { mode: "lines", useSpace: true, warnNoLines: false },
  ],
] as const)("chooses the existing lasso start for %o", (override, expected) => {
  const context: SelectionStartContext = {
    forcedRectangle: false,
    hasLines: false,
    hasLine: false,
    hasSpaceTarget: false,
    ...override,
  };
  expect(startSelection(context)).toEqual(expected);
});

it.each([
  [{ held: true }, null],
  [{ mode: "single", hasSpace: true }, "tapEnd"],
  [{ mode: "lines", hasSpace: true }, "insertSpace"],
  [{ hasPolygon: false }, "tapStart"],
  [{ small: true }, "tapStart"],
  [{ protection: true }, "protect"],
  [{ smartClip: true }, "clip"],
  [{ mode: "lines" }, "lines"],
  [{}, "region"],
  [{ current: false }, null],
] as const)("chooses the existing selection outcome for %o", (override, expected) => {
  const calls: string[] = [];
  const job: SelectionFinishJob = {
    current: true,
    mode: "freehand",
    held: false,
    hasSpace: false,
    hasPolygon: true,
    small: false,
    protection: false,
    smartClip: false,
    tap: (point) => calls.push(point === "start" ? "tapStart" : "tapEnd"),
    insertSpace: () => calls.push("insertSpace"),
    protect: () => calls.push("protect"),
    clip: () => calls.push("clip"),
    lines: () => calls.push("lines"),
    region: () => calls.push("region"),
    ...override,
  };
  finishSelection(job);
  expect(calls).toEqual(expected ? [expected] : []);
});

it("copies all element categories before finalizing the clipboard", () => {
  const kinds: string[] = [];
  const finish = vi.fn(() => true);
  const job: SelectionCopyJob = { current: true, collect: (kind) => kinds.push(kind), finish };
  expect(copySelection(job)).toBe(true);
  expect(kinds).toEqual(["strokes", "images", "textBoxes", "tables", "graphs"]);
  expect(finish).toHaveBeenCalledOnce();
  expect(copySelection({ ...job, current: false })).toBe(false);
});

function pasteJob(): SelectionPasteJob {
  return {
    current: true,
    bounds: { minX: 0, minY: 0, maxX: 10, maxY: 10 },
    page: { width: 500, height: 500 },
    visible: null,
    at: { x: 25, y: 35 },
    taken: () => false,
    place: vi.fn(() => true),
  };
}

it("places a press-point paste only while its job remains current", () => {
  const job = pasteJob();
  expect(pasteSelection(job)).toBe(true);
  expect(job.place).toHaveBeenCalledExactlyOnceWith(20, 30);
  expect(pasteSelection({ ...job, current: false })).toBe(false);
  expect(job.place).toHaveBeenCalledOnce();
});

describe("production selection plugin", () => {
  it("selects the host tool and supplies all existing lasso modes", async () => {
    let active = false;
    let gesture!: (job: SelectionGestureJob) => void;
    let finishHandler!: (job: SelectionFinishJob) => void;
    let startHandler!: (context: SelectionStartContext) => SelectionStartDecision | null;
    let moveHandler!: (job: SelectionMoveJob) => void;
    let tapHandler!: (job: SelectionTapJob) => void;
    let collectHandler!: (job: SelectionCollectJob) => void;
    let editHandler!: (job: SelectionEditJob) => void;
    let transformHandler!: (job: SelectionTransformJob) => void;
    let commitHandler!: (job: SelectionCommitJob) => void;
    let copyHandler!: (job: SelectionCopyJob) => boolean;
    let pasteHandler!: (job: SelectionPasteJob) => boolean;
    const disposeGesture = vi.fn();
    let mode: SelectionMode = "freehand";
    let controls: readonly Control[] = [];
    const toolbar = new ToolbarRegistry();
    const editingActions = new EditingActionsRegistry();
    const commands = new CommandRegistry({ add: () => {}, remove: () => {} }, () => "v");
    const saveMode = vi.fn((_view: string, value: SelectionMode) => (mode = value));
    const select = vi.fn(() => (active = true));
    const release = vi.fn(() => (active = false));
    const host = new PluginHost({
      definitions: [selectionPlugin()],
      services: {
        selection: selectionProvider({
          registerGesture: (_view, _current, handler) => {
            gesture = handler.gesture;
            finishHandler = handler.finish;
            startHandler = handler.start;
            moveHandler = handler.move;
            tapHandler = handler.tap;
            collectHandler = handler.collect;
            editHandler = handler.edit;
            transformHandler = handler.transform;
            commitHandler = handler.commit;
            copyHandler = handler.copy;
            pasteHandler = handler.paste;
            return { dispose: disposeGesture };
          },
          read: () => mode,
          setMode: saveMode,
        }),
        nativeTools: nativeToolProvider({
          active: () => active,
          select,
          release,
        }),
        ui: uiProvider({
          toolbar,
          editingActions,
          commands,
          dialogs: { open: () => ({ dispose: () => {} }) },
          notice: () => {},
          openOptions: (options) => {
            controls = options.controls;
            return { dispose: () => {} };
          },
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    host.openView("v", "document");
    const menuState: EditingState = {
      kind: "selection",
      hasInk: true,
      inkLocked: true,
      canPaste: false,
      showShrink: true,
      canShrink: false,
    };
    const operate = vi.fn();
    const menuOperations = {
      lock: operate,
      cut: operate,
      copy: operate,
      duplicate: operate,
      paste: operate,
      "shrink-selection": operate,
      delete: operate,
    };
    let selectionCurrent = true;
    const menu = () =>
      editingActions.actions("v", menuState, menuOperations, () => selectionCurrent);
    const actions = menu()!;
    expect(actions.map((action) => action.id)).toEqual([
      "lock-ink",
      "cut",
      "copy",
      "duplicate",
      "paste",
      "shrink-selection",
      "delete",
    ]);
    expect(actions[0]?.label).toBe("Unlock ink");
    expect(actions[6]).toMatchObject({ destructive: true, menuGroup: "delete" });
    actions[4]?.run?.();
    actions[5]?.run?.();
    expect(operate).not.toHaveBeenCalled();
    actions[0]?.run?.();
    expect(operate).toHaveBeenCalledOnce();
    selectionCurrent = false;
    actions[6]?.run?.();
    expect(operate).toHaveBeenCalledOnce();
    selectionCurrent = true;
    const finish = vi.fn();
    const job: SelectionGestureJob = {
      current: true,
      phase: "cancel",
      start: vi.fn(),
      move: vi.fn(),
      finish,
    };
    const oldGesture = gesture;
    const oldFinish = finishHandler;
    const oldStart = startHandler;
    const oldMove = moveHandler;
    const oldTap = tapHandler;
    const oldCollect = collectHandler;
    const oldEdit = editHandler;
    const oldTransform = transformHandler;
    const oldCommit = commitHandler;
    const oldCopy = copyHandler;
    const oldPaste = pasteHandler;
    const copied = vi.fn(() => true);
    const removed = vi.fn(() => true);
    const taken = vi.fn();
    const editJob: SelectionEditJob = {
      current: true,
      action: "cut",
      copy: copied,
      remove: removed,
      taken,
    };
    oldEdit(editJob);
    expect(copied).toHaveBeenCalledOnce();
    expect(removed).toHaveBeenCalledOnce();
    expect(taken).toHaveBeenCalledOnce();
    const collected = vi.fn();
    const collectJob: SelectionCollectJob = {
      current: true,
      filter: {
        handwriting: true,
        shapes: false,
        arrows: false,
        images: false,
        textBoxes: false,
        tables: false,
        graphs: false,
      },
      collect: collected,
      finish: vi.fn(),
    };
    oldCollect(collectJob);
    expect(collected).toHaveBeenCalledOnce();
    const parkedText = vi.fn(() => true);
    const tapJob: SelectionTapJob = {
      current: true,
      parkedText,
      heldText: vi.fn(() => false),
      prepare: vi.fn(() => true),
      text: vi.fn(() => false),
      stroke: vi.fn(() => false),
      graph: vi.fn(() => false),
      table: vi.fn(() => false),
      image: vi.fn(() => false),
    };
    oldTap(tapJob);
    expect(parkedText).toHaveBeenCalledOnce();
    const updatePoint = vi.fn();
    const moveJob: SelectionMoveJob = {
      current: true,
      mode: "single",
      held: false,
      moved: false,
      hasSpace: false,
      smartClip: false,
      stopPress: vi.fn(),
      addPoints: vi.fn(),
      updatePoint,
      dragSpace: vi.fn(),
      previewClip: vi.fn(),
      previewLasso: vi.fn(),
    };
    oldMove(moveJob);
    expect(updatePoint).toHaveBeenCalledOnce();
    const startContext: SelectionStartContext = {
      requested: "rect",
      forcedRectangle: false,
      hasLines: false,
      hasLine: false,
      hasSpaceTarget: false,
    };
    expect(oldStart(startContext)?.mode).toBe("rect");
    const region = vi.fn();
    const resultJob: SelectionFinishJob = {
      current: true,
      mode: "freehand",
      held: false,
      hasSpace: false,
      hasPolygon: true,
      small: false,
      protection: false,
      smartClip: false,
      tap: vi.fn(),
      insertSpace: vi.fn(),
      protect: vi.fn(),
      clip: vi.fn(),
      lines: vi.fn(),
      region,
    };
    oldFinish(resultJob);
    expect(region).toHaveBeenCalledOnce();
    oldGesture(job);
    expect(finish).toHaveBeenCalledOnce();
    const button = toolbar.get("selection/button")!;
    expect(button.legacyToolbarId).toBe("select");
    expect(button.hideInPractice).toBe(true);
    button.run("v");
    expect(select).toHaveBeenCalledOnce();
    expect(active).toBe(true);
    expect(controls).toHaveLength(0);
    button.run("v");
    const cards = controls[0];
    if (cards?.kind !== "choice-cards") throw new Error("Missing lasso mode cards");
    expect(cards.choices.map((choice) => choice.id)).toEqual([
      "rect",
      "freehand",
      "lines",
      "single",
    ]);
    expect(cards.read()).toBe("freehand");
    cards.change("lines");
    expect(saveMode).toHaveBeenCalledWith("v", "lines");
    expect(cards.read()).toBe("lines");
    host.changeViewDocument("v", "other");
    actions[0]?.run?.();
    expect(operate).toHaveBeenCalledOnce();
    const replacementAction = menu()?.find((action) => action.id === "lock-ink");
    expect(replacementAction).toBeDefined();
    const placed = pasteJob();
    expect(oldPaste(placed)).toBe(false);
    expect(pasteHandler(placed)).toBe(true);
    expect(placed.place).toHaveBeenCalledOnce();
    oldCollect(collectJob);
    expect(collected).toHaveBeenCalledOnce();
    collectHandler(collectJob);
    expect(collected).toHaveBeenCalledTimes(2);
    oldTap(tapJob);
    expect(parkedText).toHaveBeenCalledOnce();
    tapHandler(tapJob);
    expect(parkedText).toHaveBeenCalledTimes(2);
    oldMove(moveJob);
    expect(updatePoint).toHaveBeenCalledOnce();
    moveHandler(moveJob);
    expect(updatePoint).toHaveBeenCalledTimes(2);
    expect(oldStart(startContext)).toBeNull();
    expect(startHandler(startContext)?.mode).toBe("rect");
    oldFinish(resultJob);
    expect(region).toHaveBeenCalledOnce();
    finishHandler(resultJob);
    expect(region).toHaveBeenCalledTimes(2);
    oldGesture(job);
    expect(finish).toHaveBeenCalledOnce();
    gesture(job);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(active).toBe(true);
    expect(release).not.toHaveBeenCalled();
    await host.disable("selection");
    replacementAction?.run?.();
    expect(operate).toHaveBeenCalledOnce();
    expect(menu()).toBeNull();
    oldEdit(editJob);
    expect(copied).toHaveBeenCalledOnce();
    expect(removed).toHaveBeenCalledOnce();
    expect(taken).toHaveBeenCalledOnce();
    const translate = vi.fn();
    oldTransform({
      current: true,
      kind: "translate",
      lifted: true,
      rotate: vi.fn(),
      scale: vi.fn(),
      translate,
      lift: vi.fn(),
      paint: vi.fn(),
    });
    expect(translate).not.toHaveBeenCalled();
    oldCommit({
      current: true,
      kind: "translate",
      commit: true,
      changed: true,
      pageExists: true,
      rotate: vi.fn(),
      scale: vi.fn(),
      translate,
    });
    expect(translate).not.toHaveBeenCalled();
    const collectCopy = vi.fn();
    expect(oldCopy({ current: true, collect: collectCopy, finish: () => true })).toBe(false);
    expect(collectCopy).not.toHaveBeenCalled();
    collectHandler(collectJob);
    expect(collected).toHaveBeenCalledTimes(2);
    tapHandler(tapJob);
    expect(parkedText).toHaveBeenCalledTimes(2);
    moveHandler(moveJob);
    expect(updatePoint).toHaveBeenCalledTimes(2);
    expect(startHandler(startContext)).toBeNull();
    finishHandler(resultJob);
    expect(region).toHaveBeenCalledTimes(2);
    gesture(job);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(disposeGesture).toHaveBeenCalledTimes(2);
    expect(toolbar.get("selection/button")).toBeUndefined();
    expect(release).toHaveBeenCalledWith("v", "select");
    expect(active).toBe(false);
    await host.dispose();
  });

  it("rejects invalid modes and stale views before changing the host", async () => {
    let service!: SelectionService;
    let view!: ViewContext;
    const setMode = vi.fn();
    const plugin: PluginDefinition = {
      manifest: {
        id: "demo",
        name: "Demo",
        version: "1.0.0",
        api: "^0.2.0",
        capabilities: ["selection"],
      },
      create: () => ({
        activate: (context) => {
          service = context.service("selection");
          context.onView((next) => {
            view = next;
          });
        },
      }),
    };
    const host = new PluginHost({
      definitions: [plugin],
      services: {
        selection: selectionProvider({
          registerGesture: () => ({ dispose() {} }),
          read: () => "freehand",
          setMode,
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "first");
    // @ts-expect-error Runtime callers can still pass a value outside the public union.
    expect(() => service.setMode(view, "invalid")).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    const old = view;
    host.changeViewDocument("v", "second");
    expect(() => service.setMode(old, "rect")).toThrow(
      expect.objectContaining({ code: "StaleContext" }),
    );
    expect(setMode).not.toHaveBeenCalled();
    await host.dispose();
  });

  it("does not allow another plugin to take ownership of an active selection tool", async () => {
    const services: NativeToolService[] = [];
    const views: ViewContext[] = [];
    const definitions: PluginDefinition[] = ["first", "second"].map((id) => ({
      manifest: { id, name: id, version: "1.0.0", api: "^0.2.0", capabilities: ["nativeTools"] },
      create: () => ({
        activate: (context) => {
          services.push(context.service("nativeTools"));
          context.onView((view) => {
            views.push(view);
          });
        },
      }),
    }));
    const release = vi.fn();
    const host = new PluginHost({
      definitions,
      services: {
        nativeTools: nativeToolProvider({
          active: () => true,
          select: () => {},
          release,
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "document");
    services[0]!.own(views[0]!, "select");
    expect(() => services[1]!.own(views[1]!, "select")).toThrow(
      expect.objectContaining({ code: "DuplicateContribution" }),
    );
    await host.disable("second");
    expect(release).not.toHaveBeenCalled();
    await host.disable("first");
    expect(release).toHaveBeenCalledOnce();
    await host.dispose();
  });

  it("does not retain ownership or release a tool when acquiring its lifetime fails", () => {
    const live = new Scope("second");
    const ended = new Scope("first");
    ended.dispose();
    const view: ViewContext = {
      id: "v",
      document: "document",
      documentEpoch: 1,
      resources: live.asResources(),
    };
    const session = (id: string, viewResources: PluginSession["viewResources"]): PluginSession => ({
      pluginId: id,
      resources: live.asResources(),
      contribute: (install) => install(),
      guard: (callback) => callback,
      isCurrent: () => true,
      viewResources,
      viewContext: () => view,
    });
    const release = vi.fn();
    const provider = nativeToolProvider({ active: () => true, select: () => {}, release });
    const unavailable = provider(
      session("first", () => {
        throw new Error("view lifetime unavailable");
      }),
    );
    expect(() => unavailable.own(view, "select")).toThrow("view lifetime unavailable");
    const expired = provider(session("first", () => ended.asResources()));
    expect(() => expired.own(view, "select")).toThrow(
      expect.objectContaining({ code: "StaleContext" }),
    );
    expect(release).not.toHaveBeenCalled();
    const second = provider(session("second", () => live.asResources()));
    expect(() => second.own(view, "select")).not.toThrow();
    live.dispose();
    expect(release).toHaveBeenCalledOnce();
  });
});
