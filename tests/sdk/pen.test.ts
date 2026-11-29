import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { PluginHost } from "../../src/plugin-host/host";
import { nativeToolProvider } from "../../src/plugin-host/native-tools";
import { penProvider } from "../../src/plugin-host/pen";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import { penPlugin } from "../../src/plugins/pen";
import type {
  Control,
  PenChange,
  PenGestureContext,
  PenService,
  PenSnapshot,
  PenStartJob,
  ViewContext,
} from "../../src/sdk";

function snapshot(): PenSnapshot {
  return {
    mainSelected: false,
    practice: false,
    pen: { type: "fountain", color: "#1971c2", size: 3 },
    typeColors: {
      fountain: "#1971c2",
      ball: "#e03131",
      brush: "#9c36b5",
      calligraphy: "#000000",
      highlighter: "#fab005",
    },
    swatches: [{ color: "#1971c2", slot: 0, locked: false }],
    canPin: true,
    themeColor: "#000000",
    quickWidths: [1.22, 2, 3],
    widthPresets: [1.22, 2, 3, 5, 8, 12],
    widthStops: [1.22, 2, 3, 5, 8, 12],
    defaultWidth: 3,
    widthFloor: 0,
    strokeScale: 1,
    previewScale: 2,
    autoShape: false,
    stabilization: 0,
    canStabilize: true,
    gestures: {
      scribbleErase: true,
      scribbleErasesAll: false,
      circleLasso: true,
      straightenLines: false,
      rotateStrokesToDegree: false,
      rotationDegrees: 5,
    },
    savedPens: [{ type: "ball", color: "#e03131", size: 2 }],
    savedMatches: [],
    canSave: true,
    canEditSaved: true,
  };
}

function control(controls: readonly Control[], id: string): Control {
  const found = controls.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`Missing control ${id}`);
  return found;
}

describe("production pen plugin", () => {
  it("owns the pen, composes its complete menus, and releases it on disable", async () => {
    const state = snapshot();
    const changes: PenChange[] = [];
    let active = false;
    let start!: (job: PenStartJob) => void;
    let controls: readonly Control[] = [];
    let gesturePolicy!: (context: PenGestureContext) => boolean;
    const toolbar = new ToolbarRegistry();
    const host = new PluginHost({
      definitions: [penPlugin()],
      services: {
        pen: penProvider({
          registerStart: (_view, _current, run) => {
            start = run;
            return { dispose() {} };
          },
          registerGesturePolicy: (_view, _current, decide) => {
            gesturePolicy = decide;
            return { dispose() {} };
          },
          read: () => state,
          change: (_view, change) => {
            changes.push(change);
            switch (change.kind) {
              case "type":
                state.pen.type = change.value;
                break;
              case "color":
                state.pen.color = change.value;
                break;
              case "width":
                state.pen.size = change.value;
                break;
              case "auto-shape":
                state.autoShape = change.value;
                break;
              case "stabilization":
                state.stabilization = change.value;
                break;
              case "gestures":
                state.gestures = { ...state.gestures, ...change.value };
                break;
              case "save-current":
                state.savedPens = [...state.savedPens, { ...state.pen }];
                state.savedMatches = [state.savedPens.length - 1];
                state.canSave = false;
                break;
              case "select-saved":
                state.mainSelected = false;
                break;
            }
          },
        }),
        nativeTools: nativeToolProvider({
          active: () => active,
          select: () => {
            active = true;
            state.mainSelected = true;
          },
          release: () => {
            active = false;
          },
        }),
        ui: uiProvider({
          toolbar,
          commands: new CommandRegistry({ add: () => {}, remove: () => {} }, () => "v"),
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
    expect(gesturePolicy({ kind: "auto-shape", enabled: true, practice: false })).toBe(true);
    expect(gesturePolicy({ kind: "auto-shape", enabled: false, practice: false })).toBe(false);
    expect(gesturePolicy({ kind: "auto-shape", enabled: true, practice: true })).toBe(false);
    expect(gesturePolicy({ kind: "hold-shape", enabled: true, practice: false })).toBe(true);
    expect(gesturePolicy({ kind: "hold-shape", enabled: false, practice: false })).toBe(false);
    expect(gesturePolicy({ kind: "hold-shape", enabled: true, practice: true })).toBe(false);
    expect(gesturePolicy({ kind: "circle", enabled: true, practice: true })).toBe(false);
    expect(gesturePolicy({ kind: "scribble", enabled: true, practice: true })).toBe(true);
    expect(gesturePolicy({ kind: "straighten", enabled: true, practice: false })).toBe(true);
    expect(gesturePolicy({ kind: "recognized-line", enabled: true, practice: false })).toBe(false);
    expect(gesturePolicy({ kind: "highlighter-straighten", enabled: true, practice: true })).toBe(
      true,
    );
    const button = toolbar.get("pen/button");
    expect(button?.legacyToolbarId).toBe("pen");
    button?.run("v");
    expect(active).toBe(true);
    expect(controls).toHaveLength(0);
    button?.run("v");

    const colors = control(controls, "colors");
    const types = control(controls, "type-menu");
    const width = control(controls, "width");
    const auto = control(controls, "auto-shape");
    const saved = control(controls, "saved");
    if (
      colors.kind !== "color-strip" ||
      types.kind !== "submenu" ||
      width.kind !== "size-picker" ||
      auto.kind !== "toggle" ||
      saved.kind !== "submenu"
    )
      throw new Error("Missing pen controls");
    expect(colors.read().swatches[0]).toMatchObject({ slot: 0, locked: false });
    colors.change("#ABC");
    colors.pin(0, "#abc");
    expect(changes).toContainEqual({ kind: "color", value: "#aabbcc" });
    expect(changes).toContainEqual({ kind: "color-pin", slot: 0, value: "#aabbcc" });

    const choices = control(types.children, "types");
    const settings = control(types.children, "settings");
    const gestures = control(types.children, "gestures");
    if (
      choices.kind !== "graphic-choices" ||
      settings.kind !== "submenu" ||
      gestures.kind !== "submenu"
    )
      throw new Error("Missing nested pen controls");
    expect(choices.read().choices.map((choice) => choice.id)).toEqual([
      "fountain",
      "ball",
      "brush",
      "calligraphy",
      "highlighter",
    ]);
    expect(choices.read().choices.find((choice) => choice.id === "highlighter")?.color).toBe(
      "#fab005",
    );
    choices.change("highlighter");
    expect(state.pen.type).toBe("highlighter");
    expect(settings.heading?.()).toBe("Highlighter settings");
    expect(width.appearance).toBe("stroke");
    width.change(5);
    auto.change(true);
    expect(state.pen.size).toBe(5);
    expect(state.autoShape).toBe(true);

    const stabilization = control(settings.children, "stabilization");
    const lines = control(gestures.children, "line-gestures");
    const erasing = control(gestures.children, "erase-gestures");
    if (lines.kind !== "group" || erasing.kind !== "group")
      throw new Error("Missing pen gesture groups");
    const straighten = control(lines.children, "straightenLines");
    const rotate = control(lines.children, "rotateStrokesToDegree");
    const interval = control(lines.children, "rotationDegrees");
    const scribble = control(erasing.children, "scribbleErase");
    const eraseAll = control(erasing.children, "scribbleErasesAll");
    if (
      stabilization.kind !== "number" ||
      straighten.kind !== "toggle" ||
      rotate.kind !== "toggle" ||
      interval.kind !== "number" ||
      scribble.kind !== "toggle" ||
      eraseAll.kind !== "toggle"
    )
      throw new Error("Missing pen gesture controls");
    stabilization.change(45);
    expect(state.stabilization).toBe(45);
    expect(rotate.disabled?.()).toBe(true);
    straighten.change(true);
    expect(rotate.disabled?.()).toBe(false);
    rotate.change(true);
    expect(interval.disabled?.()).toBe(false);
    interval.change(15);
    scribble.change(false);
    expect(eraseAll.disabled?.()).toBe(true);
    expect(state.gestures.rotationDegrees).toBe(15);

    const savedList = control(saved.children, "saved-list");
    const save = control(saved.children, "save");
    if (savedList.kind !== "graphic-choices" || save.kind !== "action")
      throw new Error("Missing saved-pen controls");
    expect(savedList.read().choices[0]).toMatchObject({ style: "ball", shortcut: "1" });
    save.run();
    expect(save.state?.()).toEqual({ label: "This pen is saved", disabled: true });
    savedList.change("0");
    expect(changes).toContainEqual({ kind: "select-saved", index: 0 });
    expect(button?.isActive?.("v")).toBe(false);
    await host.disable("pen");
    const textMark = vi.fn(() => false);
    const beginInk = vi.fn();
    start({ current: true, textMark, beginInk });
    expect(textMark).not.toHaveBeenCalled();
    expect(beginInk).not.toHaveBeenCalled();
    expect(gesturePolicy({ kind: "auto-shape", enabled: true, practice: false })).toBe(false);
    expect(gesturePolicy({ kind: "hold-shape", enabled: true, practice: false })).toBe(false);
    expect(active).toBe(false);
    expect(toolbar.items()).toEqual([]);
    await host.dispose();
  });

  it("validates pen changes, isolates snapshots and rejects stale views", async () => {
    const state = snapshot();
    state.mainSelected = true;
    let service!: PenService;
    let view!: ViewContext;
    const change = vi.fn();
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "demo",
            name: "Demo",
            version: "1.0.0",
            api: "^0.2.0",
            capabilities: ["pen"],
          },
          create: () => ({
            activate: (context) => {
              service = context.service("pen");
              context.onView((next) => {
                view = next;
              });
            },
          }),
        },
      ],
      services: {
        pen: penProvider({
          registerStart: () => ({ dispose() {} }),
          registerGesturePolicy: () => ({ dispose() {} }),
          read: () => state,
          change,
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "first");
    const copy = service.read(view);
    copy.pen.color = "#ffffff";
    copy.gestures.circleLasso = false;
    expect(state.pen.color).toBe("#1971c2");
    expect(state.gestures.circleLasso).toBe(true);
    expect(copy.swatches).not.toBe(state.swatches);
    expect(copy.savedPens[0]).not.toBe(state.savedPens[0]);
    service.change(view, { kind: "color", value: "#ABC" });
    expect(change).toHaveBeenLastCalledWith("v", { kind: "color", value: "#aabbcc" });
    expect(() => service.change(view, { kind: "width", value: NaN })).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    expect(() => service.change(view, { kind: "gestures", value: { rotationDegrees: 0 } })).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    expect(() => service.change(view, { kind: "color-pin", slot: 8, value: null })).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    state.practice = true;
    expect(() => service.change(view, { kind: "type", value: "highlighter" })).toThrow(
      expect.objectContaining({ code: "Unsupported" }),
    );
    const old = view;
    host.changeViewDocument("v", "second");
    expect(() => service.read(old)).toThrow(expect.objectContaining({ code: "StaleContext" }));
    await host.dispose();
  });
});
