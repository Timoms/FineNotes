import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { PluginHost } = await import("../../src/plugin-host/host");
const { CommandRegistry } = await import("../../src/plugin-host/commands");
const { ToolbarRegistry, uiProvider, RESERVED_TOOLBAR_ALIASES } =
  await import("../../src/plugin-host/ui");
const { preferenceProvider } = await import("../../src/plugin-host/preferences");
const { CalculatorEditorRegistry, MAX_CALCULATOR_TEXT, calculatorProvider } =
  await import("../../src/plugin-host/calculator");
const { calculatorPlugin } = await import("../../src/plugins/calculator");
const { calculatorGraph } = await import("../../src/view/plugin-calculator");
const { newGraphState } = await import("../../src/view/calculator-graph");
const { CALC_WINDOW_MIN, parseCalculatorData } =
  await import("../../src/sdk/calculator-engine/calculator-store");
const { MAX_LINES } = await import("../../src/model/graph-lines");

import { type FakeWindow, fakeFloatingWindows } from "../fakes/floating-window";
import type { CalculatorPorts, HostCalculatorGraph } from "../../src/plugin-host/calculator";
import type {
  CalculatorService,
  PluginContext,
  PluginDefinition,
  PreferenceService,
  ViewContext,
} from "../../src/sdk";

/** The page-side graph the host hands the plugin, recording what it is asked. */
function fakeGraph(kind: "notebook" | "page"): HostCalculatorGraph & {
  added: string[];
  committed: string[];
} {
  const lines: { id: string; text: string }[] = [];
  const added: string[] = [];
  const committed: string[] = [];
  return {
    kind,
    angle: kind === "page" ? "deg" : null,
    added,
    committed,
    lines: () => lines.map((line) => ({ ...line })),
    addLine: (text) => {
      added.push(text);
      lines.push({ id: `l${lines.length + 1}`, text });
      return true;
    },
    setLine: (id, text) => {
      const line = lines.find((candidate) => candidate.id === id);
      if (line) line.text = text;
    },
    removeLine: (id) => {
      const index = lines.findIndex((line) => line.id === id);
      if (index >= 0) lines.splice(index, 1);
    },
    panel: () => ({ paint: vi.fn(), dispose: vi.fn() }),
    commit: (angle) => {
      committed.push(angle);
      return lines.length > 0;
    },
    popOut: kind === "notebook" ? vi.fn() : undefined,
  };
}

/** Document-level listeners the calculator installs for a hardware keyboard. */
const listeners = new Map<string, Set<(event: unknown) => void>>();

beforeEach(() => {
  listeners.clear();
  vi.stubGlobal("document", {
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(listener);
    },
    removeEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners.get(type)?.delete(listener);
    },
  });
  vi.stubGlobal("window", { setTimeout, clearTimeout });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** A key pressed on a hardware keyboard while the calculator is in use. */
function key(name: string) {
  const event = {
    key: name,
    target: null,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(),
  };
  for (const listener of listeners.get("keydown") ?? []) listener(event);
  return event;
}

async function setup(options: { extra?: PluginDefinition[]; settings?: unknown } = {}) {
  const toolbar = new ToolbarRegistry();
  const windows: FakeWindow[] = [];
  const settings: Record<string, unknown> = { calculator: options.settings };
  const settingsListeners = new Set<() => void>();
  const notebookGraph = fakeGraph("notebook");
  const ports = {
    ready: vi.fn(() => true),
    notebook: vi.fn(() => "Maths.finenotes"),
    watchSettings: vi.fn((_view, listener: () => void) => {
      settingsListeners.add(listener);
      return () => settingsListeners.delete(listener);
    }),
    insertScreen: vi.fn(() => true),
    insertText: vi.fn(() => true),
    drawMath: vi.fn((element: HTMLElement, text: string) => {
      element.setText(text);
      return { ending: "" };
    }),
    graph: vi.fn(() => notebookGraph),
  } satisfies CalculatorPorts;
  const editors = new CalculatorEditorRegistry();
  const report = vi.fn();
  const host = new PluginHost({
    definitions: [calculatorPlugin(), ...(options.extra ?? [])],
    services: {
      ui: uiProvider({
        toolbar,
        commands: new CommandRegistry({ add: vi.fn(), remove: vi.fn() }, () => null),
        dialogs: { open: () => ({ dispose: vi.fn() }) },
        notice: vi.fn(),
        floatingWindows: fakeFloatingWindows(windows),
      }),
      calculator: calculatorProvider(ports, editors),
      preferences: preferenceProvider({
        read: (name) => settings[name],
        write: async (name, value) => {
          settings[name] = value;
        },
      }),
    },
    report,
  });
  await host.start();
  host.openView("v", "document");
  return {
    host,
    toolbar,
    windows,
    settings,
    settingsListeners,
    notebookGraph,
    ports,
    editors,
    report,
  };
}

describe("calculator plugin", () => {
  it("owns the legacy calculator toolbar button", async () => {
    const s = await setup();
    expect(RESERVED_TOOLBAR_ALIASES.calculator).toBe("calculator/button");
    expect(s.toolbar.get("calculator/button")).toMatchObject({
      legacyToolbarId: "calculator",
      label: "Calculator",
      icon: "calculator",
      hideInPractice: true,
      showCaret: false,
    });
    await s.host.dispose();
  });

  it("opens the calculator window from the toolbar, and a second tap closes it", async () => {
    const s = await setup();
    s.toolbar.get("calculator/button")!.run("v");
    expect(s.windows).toHaveLength(1);
    const window = s.windows[0]!;
    expect(window.request).toMatchObject({
      view: "v",
      className: "finenotes-x-calc-window",
      title: "Calculator",
      label: "Calculator",
      closeLabel: "Close the calculator",
      minimise: false,
      min: CALC_WINDOW_MIN,
      toolbarItem: undefined,
    });
    expect(window.body.find("finenotes-x-calc")).toBeDefined();
    expect(window.body.find("finenotes-x-calc-display")).toBeDefined();
    expect(listeners.get("keydown")?.size).toBe(1);
    expect(s.settingsListeners.size).toBe(1);

    s.toolbar.get("calculator/button")!.run("v");
    expect(window.isClosed()).toBe(true);
    expect(listeners.get("keydown")?.size).toBe(0);
    expect(s.settingsListeners.size).toBe(0);

    s.toolbar.get("calculator/button")!.run("v");
    expect(s.windows).toHaveLength(2);
    expect(s.windows[1]!.isClosed()).toBe(false);
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("keeps its window place and history in the calculator setting", async () => {
    const s = await setup();
    s.toolbar.get("calculator/button")!.run("v");
    const request = s.windows[0]!.request;
    expect(request.place()).toBeNull();
    request.savePlace({ x: 20, y: 70, w: 360, h: 640 });
    expect(parseCalculatorData(s.settings.calculator).calcWindow).toEqual({
      x: 20,
      y: 70,
      w: 360,
      h: 640,
    });
    expect(request.place()).toEqual({ x: 20, y: 70, w: 360, h: 640 });

    for (const name of ["1", "+", "2", "Enter"]) key(name);
    const history = parseCalculatorData(s.settings.calculator).history["Maths.finenotes"];
    expect(history?.entries[0]).toMatchObject({ expr: "1+2", result: "3" });
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("re-reads its settings when the settings tab changes them", async () => {
    const s = await setup();
    s.toolbar.get("calculator/button")!.run("v");
    const chip = () => s.windows[0]!.body.find("finenotes-x-calc-chip")!;
    expect(chip().text).toBe("DEG");
    s.settings.calculator = { prefs: { angle: "rad" } };
    for (const listener of s.settingsListeners) listener();
    expect(chip().text).toBe("RAD");
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("Escape closes the calculator while it is in use", async () => {
    const s = await setup();
    s.toolbar.get("calculator/button")!.run("v");
    const event = key("Escape");
    expect(event.preventDefault).toHaveBeenCalled();
    expect(s.windows[0]!.isClosed()).toBe(true);
    await s.host.dispose();
  });

  it("opens for Edit graph and for a graph window line, one calculator at a time", async () => {
    const s = await setup();
    expect(s.editors.has()).toBe(true);
    s.toolbar.get("calculator/button")!.run("v");
    expect(s.editors.editLine("v", null)).toBe(true);
    expect(s.windows[0]!.isClosed()).toBe(true);
    expect(s.windows[1]!.request.title).toBe("Calculator");

    const page = fakeGraph("page");
    page.addLine("x^2");
    expect(s.editors.editGraph("v", page)).toBe(true);
    expect(s.windows[1]!.isClosed()).toBe(true);
    const editing = s.windows[2]!;
    expect(editing.request.title).toBe("Edit graph");
    // The graph pane, with Update graph in place of Insert graph.
    const update = editing.body
      .findAll("finenotes-x-calc-insert")
      .find((button) => button.text === "Update graph");
    expect(update).toBeDefined();
    expect(editing.body.find("finenotes-x-calc-popout")).toBeUndefined();
    expect(s.editors.editGraph("w", page)).toBe(false);
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("closes its window, drops its listeners and withdraws the graph editor when disabled", async () => {
    const s = await setup();
    s.toolbar.get("calculator/button")!.run("v");
    await s.host.disable("calculator");
    expect(s.windows[0]!.isClosed()).toBe(true);
    expect(listeners.get("keydown")?.size).toBe(0);
    expect(listeners.get("pointerdown")?.size).toBe(0);
    expect(s.settingsListeners.size).toBe(0);
    expect(s.toolbar.get("calculator/button")).toBeUndefined();
    expect(s.editors.has()).toBe(false);
    expect(s.editors.editLine("v", null)).toBe(false);

    await s.host.enable("calculator");
    expect(s.editors.has()).toBe(true);
    s.toolbar.get("calculator/button")!.run("v");
    expect(s.windows.at(-1)!.isClosed()).toBe(false);
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });
});

describe("calculator preference", () => {
  it("is the calculator plugin's alone, and reads back well formed", async () => {
    let preferences!: PreferenceService;
    const probe: PluginDefinition = {
      manifest: {
        id: "probe",
        name: "Probe",
        version: "1.0.0",
        api: "^0.1.0",
        capabilities: ["preferences"],
      },
      create: () => ({
        activate: (context) => {
          preferences = context.service("preferences");
        },
      }),
    };
    const s = await setup({ extra: [probe], settings: "junk" });
    const denied = expect.objectContaining({ code: "PermissionDenied" });
    expect(() => preferences.get("calculator")).toThrow(denied);
    await expect(preferences.set("calculator", parseCalculatorData(null))).rejects.toEqual(denied);
    expect(s.settings.calculator).toBe("junk");

    // The plugin still opens, reading the junk as an empty calculator.
    s.toolbar.get("calculator/button")!.run("v");
    expect(s.windows[0]!.isClosed()).toBe(false);
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });
});

describe("calculator capability", () => {
  function probe(capture: (context: PluginContext, view: () => ViewContext) => void) {
    const definition: PluginDefinition = {
      manifest: {
        id: "probe",
        name: "Probe",
        version: "1.0.0",
        api: "^0.1.0",
        capabilities: ["calculator"],
      },
      create: () => ({
        activate: (context) => {
          let current!: ViewContext;
          context.onView((view) => {
            current = view;
          });
          capture(context, () => current);
        },
      }),
    };
    return definition;
  }

  async function probeSetup() {
    let calculator!: CalculatorService;
    let view!: () => ViewContext;
    const s = await setup({
      extra: [
        probe((context, current) => {
          calculator = context.service("calculator");
          view = current;
        }),
      ],
    });
    return { ...s, calculator, view: view() };
  }

  const code = (name: string) => expect.objectContaining({ code: name });

  it("checks what a plugin puts on the page", async () => {
    const s = await probeSetup();
    const { calculator, view } = s;
    expect(calculator.notebook(view)).toBe("Maths.finenotes");
    expect(calculator.insertScreen(view, "1+2", "3", 10)).toBe(true);
    expect(s.ports.insertScreen).toHaveBeenLastCalledWith("v", "1+2", "3", 10);
    expect(calculator.insertScreen(view, null, "11", 2)).toBe(true);
    expect(() => calculator.insertScreen(view, null, "3", 7 as never)).toThrow(
      code("InvalidInput"),
    );
    expect(() => calculator.insertScreen(view, null, " ", 10)).toThrow(code("InvalidInput"));
    expect(() => calculator.insertText(view, "x".repeat(MAX_CALCULATOR_TEXT + 1))).toThrow(
      code("InvalidInput"),
    );
    expect(calculator.insertText(view, "Answer: 3")).toBe(true);
    s.ports.ready.mockReturnValue(false);
    expect(() => calculator.insertText(view, "3")).toThrow(code("Unsupported"));
    await s.host.dispose();
  });

  it("lays math out with checked options", async () => {
    const s = await probeSetup();
    const element = {} as HTMLElement;
    s.ports.drawMath.mockImplementation(() => ({ ending: "frac" }));
    expect(s.calculator.drawMath(element, "1/2")).toEqual({ ending: "frac" });
    expect(s.ports.drawMath).toHaveBeenLastCalledWith(element, "1/2", {
      base: 10,
      graph: false,
      relations: false,
    });
    s.calculator.drawMath(element, "", { base: 16, graph: true, relations: true });
    expect(s.ports.drawMath).toHaveBeenLastCalledWith(element, "", {
      base: 16,
      graph: true,
      relations: true,
    });
    expect(() => s.calculator.drawMath(element, "1", { base: 3 as never })).toThrow(
      code("InvalidInput"),
    );
    await s.host.dispose();
  });

  it("checks graph lines, angles and the page graph's missing window", async () => {
    const s = await probeSetup();
    const graph = s.calculator.graph(s.view);
    expect(graph.kind).toBe("notebook");
    expect(graph.addLine("sin(x)")).toBe(true);
    expect(() => graph.addLine(" ")).toThrow(code("InvalidInput"));
    expect(() => graph.setLine("nope", "x")).toThrow(code("InvalidInput"));
    const [line] = graph.lines();
    graph.setLine(line!.id, "cos(x)");
    expect(graph.lines()).toEqual([{ id: line!.id, text: "cos(x)" }]);
    expect(() => graph.commit("grad" as never)).toThrow(code("InvalidInput"));
    expect(graph.commit("rad")).toBe(true);
    graph.popOut();
    expect(s.notebookGraph.popOut).toHaveBeenCalledOnce();

    await s.host.dispose();
  });

  it("refuses a second graph editor and an invalid one", async () => {
    const s = await probeSetup();
    expect(() => s.calculator.graphEditor({ editLine: vi.fn() } as never)).toThrow(
      code("InvalidInput"),
    );
    expect(() => s.calculator.graphEditor({ editLine: vi.fn(), editGraph: vi.fn() })).toThrow(
      code("DuplicateContribution"),
    );
    await s.host.disable("calculator");
    const editLine = vi.fn();
    s.calculator.graphEditor({ editLine, editGraph: vi.fn() });
    expect(s.editors.editLine("v", "l1")).toBe(true);
    expect(editLine).toHaveBeenCalledWith(expect.objectContaining({ id: "v" }), "l1");
    await s.host.dispose();
  });

  it("hands Edit graph a checked page graph whose window cannot pop out", async () => {
    const s = await probeSetup();
    await s.host.disable("calculator");
    let received:
      Parameters<Parameters<CalculatorService["graphEditor"]>[0]["editGraph"]>[1] | null = null;
    s.calculator.graphEditor({
      editLine: vi.fn(),
      editGraph: (_view, graph) => (received = graph),
    });
    const page = fakeGraph("page");
    expect(s.editors.editGraph("v", page)).toBe(true);
    expect(received!.kind).toBe("page");
    expect(received!.angle).toBe("deg");
    expect(() => received!.popOut()).toThrow(code("Unsupported"));
    expect(() => received!.addLine("x".repeat(MAX_CALCULATOR_TEXT + 1))).toThrow(
      code("InvalidInput"),
    );
    await s.host.dispose();
  });
});

describe("calculator graph backend", () => {
  it("adds, edits and removes lines, refusing duplicates and more than the maximum", () => {
    const state = newGraphState();
    const commit = vi.fn(() => true);
    const graph = calculatorGraph(state, { kind: "notebook", angle: null, commit });
    expect(graph.addLine("x")).toBe(true);
    expect(graph.addLine("x")).toBe(false);
    for (let n = 2; n <= MAX_LINES; n++) expect(graph.addLine(`${n}x`)).toBe(true);
    expect(graph.addLine("x^2")).toBe(false);
    expect(state.spec.expressions).toHaveLength(MAX_LINES);
    const [first] = graph.lines();
    graph.setLine(first!.id, "x+1");
    graph.removeLine("missing");
    expect(state.spec.expressions![0]).toBe("x+1");
    graph.removeLine(first!.id);
    expect(graph.lines()).toHaveLength(MAX_LINES - 1);
    expect(graph.commit("deg")).toBe(true);
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({ angle: "deg" }));
  });

  it("commits nothing without lines", () => {
    const commit = vi.fn(() => true);
    const graph = calculatorGraph(newGraphState(), { kind: "page", angle: "rad", commit });
    expect(graph.commit("rad")).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(graph.popOut).toBeUndefined();
  });
});
