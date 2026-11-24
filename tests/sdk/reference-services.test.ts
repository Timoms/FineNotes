import { describe, expect, it } from "vitest";
import { CommandRegistry, type CommandPort } from "../../src/plugin-host/commands";
import { PluginHost, type PluginProblem } from "../../src/plugin-host/host";
import { cleanPrimitives, LayerRegistry, MAX_PRIMITIVES } from "../../src/plugin-host/layers";
import { MAX_VALUE_BYTES, pluginDataOf, storageProvider } from "../../src/plugin-host/storage";
import { checkSettings, ToolRegistry, type ToolPorts } from "../../src/plugin-host/tools";
import { ToolbarRegistry, uiProvider, type DialogPort } from "../../src/plugin-host/ui";
import { REFERENCE_PLUGIN_IDS, bundledPlugins } from "../../src/plugins";
import {
  DEFAULT_PRESETS,
  decodePresets,
  referencePenPlugin,
  settingsOf,
  withActive,
} from "../../src/plugins/reference-pen";
import {
  fromRulerFrame,
  hitRuler,
  referenceRulerPlugin,
  rulerScene,
  toRulerFrame,
} from "../../src/plugins/reference-ruler";
import {
  DEFAULT_WATERMARK,
  decodeWatermark,
  pageSelected,
  referenceWatermarkPlugin,
  watermarkScene,
} from "../../src/plugins/reference-watermark";
import {
  isPluginHostError,
  type Capability,
  type Control,
  type DrawingSettings,
  type JsonValue,
  type PageInfo,
  type PluginContext,
  type PluginDefinition,
  type ValueStore,
  type ViewContext,
  type ViewportFrame,
} from "../../src/sdk";

interface OpenOptions {
  view: string;
  title: string;
  controls: readonly Control[];
  closed: () => void;
  disposed: boolean;
}

/**
 * The real host and registries, with fakes where FineNotes would touch
 * Obsidian or a notebook view: an in-memory settings file, a palette, a
 * dialog and options port, and views that remember the pen they write with.
 */
function harness(
  definitions: PluginDefinition[],
  saved: Record<string, Record<string, JsonValue>> = {},
) {
  const data = saved;
  const writes: { pluginId: string; key: string; value: JsonValue }[] = [];
  const palette = new Map<string, { checkCallback: (checking: boolean) => boolean }>();
  const port: CommandPort = {
    add: (command) => void palette.set(command.id, command),
    remove: (id) => palette.delete(id),
  };
  let activeView: string | null = null;
  const commands = new CommandRegistry(port, () => activeView);
  const toolbar = new ToolbarRegistry();
  const dialogs: { title: string; controls: readonly Control[]; disposed: boolean }[] = [];
  const dialogPort: DialogPort = {
    open: ({ title, controls }) => {
      const dialog = { title, controls, disposed: false };
      dialogs.push(dialog);
      return { dispose: () => void (dialog.disposed = true) };
    },
  };
  /** The pen each view writes with, as InkView would hold it. */
  const pens = new Map<string, DrawingSettings>();
  const options: OpenOptions[] = [];
  const toolPorts: ToolPorts = {
    applyPen: (view, settings) => void pens.set(view, settings),
    holds: (view, settings) => JSON.stringify(pens.get(view)) === JSON.stringify(settings),
    openOptions: ({ view, title, controls, closed }) => {
      const open: OpenOptions = { view, title, controls, closed, disposed: false };
      options.push(open);
      return { dispose: () => void (open.disposed = true) };
    },
  };
  const tools = new ToolRegistry(toolPorts);
  const layers = new LayerRegistry();
  const problems: PluginProblem[] = [];
  const host = new PluginHost({
    definitions,
    services: {
      commands: commands.provider,
      ui: uiProvider({
        toolbar,
        commands,
        dialogs: dialogPort,
        notice: () => {},
        tools,
        openOptions: toolPorts.openOptions,
      }),
      storage: storageProvider({
        read: (pluginId, key) => data[pluginId]?.[key],
        write: (pluginId, key, value) => {
          writes.push({ pluginId, key, value });
          data[pluginId] = { ...data[pluginId], [key]: value };
          return Promise.resolve();
        },
      }),
      tools: tools.provider,
      overlays: layers.overlays,
      decorations: layers.decorations,
    },
    report: (problem) => problems.push(problem),
  });
  return {
    host,
    data,
    writes,
    palette,
    toolbar,
    dialogs,
    pens,
    options,
    tools,
    layers,
    problems,
    setActiveView: (view: string | null) => (activeView = view),
    run: (id: string) => palette.get(id)?.checkCallback(false),
  };
}

function plugin(
  id: string,
  capabilities: Capability[],
  activate: (context: PluginContext) => void | Promise<void>,
): PluginDefinition {
  return {
    manifest: { id, name: id, version: "1.0.0", api: "^0.1.0", capabilities },
    create: () => ({ activate }),
  };
}

const errorCode = (error: unknown) => (isPluginHostError(error) ? error.code : undefined);
const FRAME: ViewportFrame = { width: 800, height: 600, pxPerMm: 4 };
const PAGE: PageInfo = { index: 0, count: 3, widthMm: 210, heightMm: 297 };

/** Wait for `set`'s write and listeners (they run after a resolved promise). */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("plugin toolbar menus", () => {
  it("opens plugin controls in the selected view and closes them when the view changes", async () => {
    const h = harness([
      plugin("demo", ["ui"], (context) => {
        context.service("ui").toolbar({
          id: "demo/menu",
          label: "Options",
          icon: "settings",
          action: {
            menu: (view) => [{ kind: "markdown", id: "view", markdown: view.id }],
          },
        });
      }),
    ]);
    await h.host.start();
    h.host.openView("v1", "doc");
    const item = h.toolbar.get("demo/menu");
    item?.run(null);
    expect(h.options).toHaveLength(0);
    item?.run("v1");
    expect(h.options[0]).toMatchObject({
      view: "v1",
      title: "Options",
      controls: [{ kind: "markdown", id: "view", markdown: "v1" }],
    });
    h.options[0]?.closed();
    expect(h.options[0]?.disposed).toBe(true);
    item?.run("v1");
    h.host.changeViewDocument("v1", "other");
    expect(h.options[1]?.disposed).toBe(true);
    item?.run("v1");
    await h.host.disable("demo");
    expect(h.options[2]?.disposed).toBe(true);
    expect(h.toolbar.get("demo/menu")).toBeUndefined();
  });

  it("isolates a plugin whose menu callback fails", async () => {
    const h = harness([
      plugin("demo", ["ui"], (context) => {
        context.service("ui").toolbar({
          id: "demo/menu",
          label: "Options",
          icon: "settings",
          action: {
            menu: () => {
              throw new Error("menu failed");
            },
          },
        });
      }),
    ]);
    await h.host.start();
    h.host.openView("v1", "doc");
    h.toolbar.get("demo/menu")?.run("v1");
    await settle();
    expect(h.host.status("demo")?.state).toBe("failed");
    expect(h.options).toHaveLength(0);
    expect(h.problems).toHaveLength(1);
  });

  it("rejects invalid nested controls before opening a menu", async () => {
    const h = harness([
      plugin("demo", ["ui"], (context) => {
        context.service("ui").toolbar({
          id: "demo/menu",
          label: "Options",
          icon: "settings",
          action: {
            menu: () => [
              {
                kind: "group",
                id: "group",
                label: "Group",
                children: [
                  {
                    kind: "number",
                    id: "bad",
                    label: "Invalid",
                    min: 2,
                    max: 1,
                    step: 1,
                    read: () => 1,
                    change: () => {},
                  },
                ],
              },
            ],
          },
        });
      }),
    ]);
    await h.host.start();
    h.host.openView("v1", "doc");
    h.toolbar.get("demo/menu")?.run("v1");
    await settle();
    expect(h.options).toHaveLength(0);
    expect(errorCode(h.problems[0]?.error)).toBe("InvalidInput");
  });
});

describe("storage service", () => {
  it("opens a saved value, decodes it, and saves a copy of what is set", async () => {
    let store: ValueStore<{ n: number }> | null = null;
    const h = harness(
      [
        plugin("demo", ["storage"], async (context) => {
          store = await context
            .service("storage")
            .open("count", { n: 0 }, (saved) => saved as { n: number });
        }),
      ],
      { demo: { count: { n: 4 } } },
    );
    await h.host.start();
    expect(store!.get()).toEqual({ n: 4 });
    const seen: number[] = [];
    store!.subscribe((value) => seen.push(value.n));
    const next = { n: 5 };
    await store!.set(next);
    next.n = 99;
    expect(h.data.demo?.count).toEqual({ n: 5 });
    expect(store!.get()).toEqual({ n: 99 });
    expect(seen).toEqual([5]);
  });

  it("refuses bad keys and values that would not survive a save", async () => {
    const errors: unknown[] = [];
    const h = harness([
      plugin("demo", ["storage"], async (context) => {
        const storage = context.service("storage");
        await storage.open("Bad Key", 0, () => 0).catch((e: unknown) => errors.push(e));
        try {
          await storage.open("bad key", 0, () => 0);
        } catch (e) {
          errors.push(e);
        }
        const store = await storage.open<JsonValue>("ok", 0, (saved) => saved);
        for (const value of [Number.NaN, new Date() as unknown, "x".repeat(MAX_VALUE_BYTES + 1)]) {
          await store.set(value as JsonValue).catch((e: unknown) => errors.push(e));
        }
        const cycle: Record<string, unknown> = {};
        cycle.self = cycle;
        await store.set(cycle as JsonValue).catch((e: unknown) => errors.push(e));
      }),
    ]);
    await h.host.start().catch(() => {});
    expect(errors.map(errorCode)).toEqual(Array(6).fill("InvalidInput"));
    expect(h.writes).toEqual([]);
  });

  it("keeps a saved value it cannot decode, and refuses to overwrite it", async () => {
    let store: ValueStore<number> | null = null;
    const h = harness(
      [
        plugin("demo", ["storage"], async (context) => {
          store = await context.service("storage").open("v", 1, () => {
            throw new Error("newer format");
          });
        }),
      ],
      { demo: { v: { version: 2 } } },
    );
    await h.host.start();
    expect(store!.get()).toBe(1);
    await expect(store!.set(2)).rejects.toSatisfy((e) => errorCode(e) === "InvalidInput");
    expect(h.data.demo?.v).toEqual({ version: 2 });
  });

  it("stops listeners and refuses writes once the plugin is disabled", async () => {
    let store: ValueStore<number> | null = null;
    const seen: number[] = [];
    const h = harness([
      plugin("demo", ["storage"], async (context) => {
        store = await context.service("storage").open("v", 0, (saved) => saved as number);
        store.subscribe((value) => seen.push(value));
      }),
    ]);
    await h.host.start();
    const stale = store!;
    await h.host.disable("demo");
    await expect(stale.set(1)).rejects.toSatisfy((e) => errorCode(e) === "StaleContext");
    expect(seen).toEqual([]);
    expect(h.host.liveResourceCount()).toBe(0);
  });

  it("reads only plain records per plugin from the settings file", () => {
    expect(pluginDataOf(undefined)).toEqual({});
    expect(pluginDataOf([1])).toEqual({});
    const saved = { a: { x: 1 }, b: "nope", c: [1] };
    const read = pluginDataOf(saved);
    expect(read).toEqual({ a: { x: 1 } });
    expect(read.a).not.toBe(saved.a);
  });
});

describe("tools service", () => {
  const ink: DrawingSettings = { pen: "ball", color: "#112233", widthMm: 0.4 };

  function toolPlugin(id = "demo", settings = () => ink) {
    return plugin(id, ["tools", "ui"], (context) => {
      context.service("tools").registerDrawing({
        id: `${id}/pen`,
        label: "Pen",
        settings,
        options: () => [{ kind: "markdown", id: "hint", markdown: "Options" }],
      });
      context
        .service("ui")
        .toolbar({ id: `${id}/button`, label: "Pen", icon: "pen", action: { tool: `${id}/pen` } });
    });
  }

  it("picks the tool on the first tap and opens its options on the next", async () => {
    const h = harness([toolPlugin()]);
    await h.host.start();
    h.host.openView("v1", "doc");
    const item = h.toolbar.get("demo/button");
    expect(item?.isActive?.("v1")).toBe(false);
    item?.run("v1");
    expect(h.pens.get("v1")).toEqual(ink);
    expect(item?.isActive?.("v1")).toBe(true);
    expect(h.options).toEqual([]);
    item?.run("v1");
    expect(h.options.map((open) => open.title)).toEqual(["Pen"]);
    // The user picked another pen: the next tap picks the tool again.
    h.pens.set("v1", { pen: "brush", color: "#000000", widthMm: 1 });
    expect(item?.isActive?.("v1")).toBe(false);
    item?.run("v1");
    expect(h.options).toHaveLength(1);
    expect(h.pens.get("v1")).toEqual(ink);
  });

  it("closes the options with the view, and forgets them once the user closes them", async () => {
    const h = harness([toolPlugin()]);
    await h.host.start();
    h.host.openView("v1", "doc");
    const item = h.toolbar.get("demo/button");
    item?.run("v1");
    item?.run("v1");
    h.options[0]!.closed();
    item?.run("v1");
    h.host.closeView("v1");
    expect(h.options.map((open) => open.disposed)).toEqual([true, true]);
  });

  it("re-applies changed settings only where the tool is still in hand", async () => {
    let current = ink;
    let refresh = () => {};
    const h = harness([
      plugin("demo", ["tools"], (context) => {
        const tools = context.service("tools");
        tools.registerDrawing({ id: "demo/pen", label: "Pen", settings: () => current });
        refresh = () => tools.refresh("demo/pen");
      }),
    ]);
    await h.host.start();
    h.host.openView("v1", "doc");
    h.host.openView("v2", "doc");
    h.tools.tap("demo/pen", "v1", "demo/pen");
    h.tools.tap("demo/pen", "v2", "demo/pen");
    const other: DrawingSettings = { pen: "brush", color: "#000000", widthMm: 1 };
    h.pens.set("v2", other);
    current = { ...ink, widthMm: 2 };
    refresh();
    expect(h.pens.get("v1")).toEqual(current);
    expect(h.pens.get("v2")).toEqual(other);
  });

  it("refuses settings the host cannot write with, and stops the plugin on a bad tap", async () => {
    expect(checkSettings("demo", { pen: "ball", color: "#ABCDEF", widthMm: 1 }).color).toBe(
      "#abcdef",
    );
    for (const bad of [
      { pen: "laser", color: "#000000", widthMm: 1 },
      { pen: "ball", color: "red", widthMm: 1 },
      { pen: "ball", color: "#000000", widthMm: 0 },
      { pen: "ball", color: "#000000", widthMm: 6 },
    ]) {
      expect(() => checkSettings("demo", bad as DrawingSettings)).toThrow(
        expect.objectContaining({ code: "InvalidInput" }),
      );
    }
    const h = harness([toolPlugin("demo", () => ({ ...ink, widthMm: Number.NaN }))]);
    await h.host.start();
    h.host.openView("v1", "doc");
    h.toolbar.get("demo/button")?.run("v1");
    expect(h.pens.has("v1")).toBe(false);
    await settle();
    expect(h.host.status("demo")?.state).toBe("failed");
    expect(h.tools.has("demo/pen")).toBe(false);
  });

  it("refuses duplicates, another plugin's tool and a stale view", async () => {
    const errors: unknown[] = [];
    let held: ViewContext | null = null;
    let select: (view: ViewContext) => void = () => {};
    const h = harness([
      toolPlugin("first"),
      plugin("second", ["tools"], (context) => {
        const tools = context.service("tools");
        for (const call of [
          () => tools.registerDrawing({ id: "second/pen", label: " ", settings: () => ink }),
          () => tools.registerDrawing({ id: "first/pen", label: "Mine", settings: () => ink }),
          () => tools.refresh("first/pen"),
        ]) {
          try {
            call();
          } catch (e) {
            errors.push(e);
          }
        }
        tools.registerDrawing({ id: "second/pen", label: "Pen", settings: () => ink });
        context.onView((view) => void (held ??= view));
        select = (view) => tools.select(view, "second/pen");
      }),
    ]);
    await h.host.start();
    expect(errors.map(errorCode)).toEqual(["InvalidInput", "InvalidInput", "InvalidInput"]);
    expect(h.host.status("second")?.state).toBe("active");
    h.host.openView("v1", "a");
    const before = held!;
    h.host.changeViewDocument("v1", "b");
    expect(() => select(before)).toThrow(expect.objectContaining({ code: "StaleContext" }));
    expect(h.pens.has("v1")).toBe(false);
  });

  it("unregisters the tool when its plugin is disabled", async () => {
    const h = harness([toolPlugin()]);
    await h.host.start();
    expect(h.tools.has("demo/pen")).toBe(true);
    await h.host.disable("demo");
    expect(h.tools.has("demo/pen")).toBe(false);
    expect(h.toolbar.get("demo/button")).toBeUndefined();
    await h.host.enable("demo");
    expect(h.tools.has("demo/pen")).toBe(true);
  });

  it("refuses a tool toolbar item where the host has no tools", async () => {
    const problems: PluginProblem[] = [];
    const host = new PluginHost({
      definitions: [toolPlugin()].map((definition) => ({
        ...definition,
        manifest: { ...definition.manifest, capabilities: ["ui"] as Capability[] },
        create: () => ({
          activate: (context: PluginContext) => {
            context.service("ui").toolbar({
              id: "demo/button",
              label: "Pen",
              icon: "pen",
              action: { tool: "demo/pen" },
            });
          },
        }),
      })),
      services: {
        ui: uiProvider({
          toolbar: new ToolbarRegistry(),
          commands: new CommandRegistry({ add: () => {}, remove: () => {} }, () => null),
          dialogs: { open: () => ({ dispose: () => {} }) },
          notice: () => {},
        }),
      },
      report: (problem) => problems.push(problem),
    });
    await host.start();
    expect(errorCode(problems[0]?.error)).toBe("Unsupported");
  });
});

describe("overlays and decorations", () => {
  function layerPlugin(id: string, onView: (context: PluginContext, view: ViewContext) => void) {
    return plugin(id, ["overlays", "decorations"], (context) => {
      context.onView((view) => onView(context, view));
    });
  }

  it("paints decorations per page and overlays per frame, and repaints on invalidate", async () => {
    let label = "A";
    const handles: { invalidate(): void }[] = [];
    const h = harness([
      layerPlugin("demo", (context, view) => {
        handles.push(
          context.service("decorations").add(view, {
            paint: (page) => [
              {
                kind: "text",
                at: { x: page.widthMm / 2, y: 10 },
                text: label,
                fontSize: 5,
                color: "#000000",
              },
            ],
          }),
        );
        context.service("overlays").add(view, {
          paint: (frame) => [
            {
              kind: "path",
              points: [
                { x: 0, y: 0 },
                { x: frame.width, y: 0 },
              ],
            },
          ],
        });
      }),
    ]);
    await h.host.start();
    let repaints = 0;
    h.layers.subscribe("v1", () => repaints++);
    h.host.openView("v1", "doc");
    expect(repaints).toBe(2);
    expect(h.layers.pagePrimitives("v1", PAGE)).toEqual([
      { kind: "text", at: { x: 105, y: 10 }, text: "A", fontSize: 5, color: "#000000" },
    ]);
    expect(h.layers.overlayPrimitives("v1", FRAME)[0]).toMatchObject({ kind: "path" });
    label = "B";
    handles[0]!.invalidate();
    expect(repaints).toBe(3);
    expect(h.layers.pagePrimitives("v1", PAGE)[0]).toMatchObject({ text: "B" });
  });

  it("removes a view's layers when the view closes or the plugin stops", async () => {
    const h = harness([
      layerPlugin("demo", (context, view) => {
        context.service("overlays").add(view, { paint: () => [] });
      }),
    ]);
    await h.host.start();
    h.host.openView("v1", "doc");
    h.host.openView("v2", "doc");
    h.host.closeView("v1");
    expect(h.layers.isEmpty("v1")).toBe(true);
    expect(h.layers.isEmpty("v2")).toBe(false);
    await h.host.disable("demo");
    expect(h.layers.isEmpty("v2")).toBe(true);
    expect(h.host.liveResourceCount()).toBe(0);
  });

  it("offers a press to the topmost overlay first, and guards its move and end", async () => {
    const calls: string[] = [];
    const h = harness([
      layerPlugin("below", (context, view) => {
        context.service("overlays").add(view, {
          paint: () => [],
          press: () => ({ move: () => void calls.push("below"), end: () => {} }),
        });
      }),
      layerPlugin("above", (context, view) => {
        context.service("overlays").add(view, {
          paint: () => [],
          press: (point) =>
            point.x < 100
              ? {
                  move: () => {
                    throw new Error("boom");
                  },
                  end: () => void calls.push("above end"),
                }
              : null,
        });
      }),
    ]);
    await h.host.start();
    h.host.openView("v1", "doc");
    h.layers.press("v1", { x: 500, y: 0 }, FRAME)?.move({ x: 1, y: 1 });
    expect(calls).toEqual(["below"]);
    const press = h.layers.press("v1", { x: 10, y: 0 }, FRAME);
    expect(() => press?.move({ x: 1, y: 1 })).not.toThrow();
    press?.end();
    await settle();
    expect(calls).toEqual(["below"]);
    expect(h.host.status("above")?.state).toBe("failed");
    expect(h.problems.map((problem) => problem.pluginId)).toEqual(["above"]);
    // The failed plugin's overlay is gone; the other one gets the press now.
    h.layers.press("v1", { x: 10, y: 0 }, FRAME)?.move({ x: 1, y: 1 });
    expect(calls).toEqual(["below", "below"]);
  });

  it("stops a plugin whose paint throws, and refuses a stale view", async () => {
    let stale: ViewContext | null = null;
    let addError: unknown = null;
    const h = harness([
      layerPlugin("broken", (context, view) => {
        context.service("decorations").add(view, {
          paint: () => {
            throw new Error("paint");
          },
        });
      }),
      layerPlugin("late", (context, view) => {
        if (!stale) stale = view;
        else {
          try {
            context.service("overlays").add(stale, { paint: () => [] });
          } catch (e) {
            addError = e;
          }
        }
      }),
    ]);
    await h.host.start();
    h.host.openView("v1", "a");
    expect(h.layers.pagePrimitives("v1", PAGE)).toEqual([]);
    await settle();
    expect(h.host.status("broken")?.state).toBe("failed");
    h.host.changeViewDocument("v1", "b");
    expect(errorCode(addError)).toBe("StaleContext");
  });

  it("drops primitives the host cannot draw", () => {
    const line = {
      kind: "path" as const,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    };
    expect(
      cleanPrimitives([
        line,
        { kind: "path", points: [{ x: 0, y: 0 }] },
        {
          kind: "path",
          points: [
            { x: 0, y: Number.NaN },
            { x: 1, y: 1 },
          ],
        },
        { kind: "text", at: { x: 0, y: 0 }, text: "x".repeat(501), fontSize: 4, color: "#000000" },
        { kind: "text", at: { x: 0, y: 0 }, text: "ok", fontSize: 0, color: "#000000" },
        { kind: "circle" } as never,
        null as never,
      ]),
    ).toEqual([line]);
    expect(cleanPrimitives("nope" as never)).toEqual([]);
    expect(cleanPrimitives(Array(MAX_PRIMITIVES + 5).fill(line))).toHaveLength(MAX_PRIMITIVES);
  });
});

describe("reference plugins", () => {
  it("are bundled, and listed as the reference set", () => {
    const ids = bundledPlugins({ releaseNotes: () => "" }).map(
      (definition) => definition.manifest.id,
    );
    expect(ids).toEqual(["changelog", ...REFERENCE_PLUGIN_IDS]);
  });

  describe("pen", () => {
    it("decodes presets field by field, keeping good fields and the count", () => {
      expect(decodePresets(null)).toBe(DEFAULT_PRESETS);
      const decoded = decodePresets({
        active: 7,
        presets: [{ name: "Mine", pen: "laser", color: "#ABCDEF", widthMm: 99 }, "junk"],
      });
      expect(decoded.active).toBe(0);
      expect(decoded.presets).toHaveLength(3);
      expect(decoded.presets[0]).toEqual({
        name: "Mine",
        pen: "fountain",
        color: "#abcdef",
        widthMm: 5,
      });
      expect(decoded.presets[1]).toEqual(DEFAULT_PRESETS.presets[1]);
    });

    it("picks its active preset, opens its options, and saves an edit that applies at once", async () => {
      const h = harness([referencePenPlugin()]);
      await h.host.start();
      expect(h.problems).toEqual([]);
      h.host.openView("v1", "doc");
      h.setActiveView("v1");
      h.run("reference-pen/pick");
      expect(h.pens.get("v1")).toEqual(settingsOf(DEFAULT_PRESETS));
      h.toolbar.get("reference-pen/button")?.run("v1");
      const controls = h.options[0]!.controls;
      expect(controls.map((control) => control.id)).toEqual(["preset", "pen", "color", "width"]);
      const width = controls.find((control) => control.id === "width");
      if (width?.kind !== "number") throw new Error("no width control");
      width.change(1.2);
      await settle();
      expect(h.pens.get("v1")?.widthMm).toBe(1.2);
      expect(h.data["reference-pen"]?.presets).toEqual(
        withActive(DEFAULT_PRESETS, { widthMm: 1.2 }),
      );
    });

    it("starts from saved presets", async () => {
      const saved = withActive({ ...DEFAULT_PRESETS, active: 2 }, { color: "#00ff00" });
      const h = harness([referencePenPlugin()], { "reference-pen": { presets: saved } });
      await h.host.start();
      h.host.openView("v1", "doc");
      h.toolbar.get("reference-pen/button")?.run("v1");
      expect(h.pens.get("v1")).toEqual({ pen: "highlighter", color: "#00ff00", widthMm: 1.5 });
    });
  });

  describe("ruler", () => {
    const pose = { center: { x: 400, y: 300 }, angleDeg: 30 };

    it("converts between the viewport and its own frame", () => {
      const point = { x: 123, y: 456 };
      const back = fromRulerFrame(pose, toRulerFrame(pose, point));
      expect(back.x).toBeCloseTo(point.x);
      expect(back.y).toBeCloseTo(point.y);
      const along = fromRulerFrame(pose, { x: 10, y: 0 });
      expect(along.x - 400).toBeCloseTo(10 * Math.cos(Math.PI / 6));
      expect(along.y - 300).toBeCloseTo(10 * Math.sin(Math.PI / 6));
    });

    it("is grabbed by its body to move and by its ends to turn, at any zoom", () => {
      const flat = { center: { x: 400, y: 300 }, angleDeg: 0 };
      // 150 mm at 4 px/mm: 600 px long, from x = 100 to 700.
      expect(hitRuler(flat, FRAME, { x: 400, y: 300 })).toBe("move");
      expect(hitRuler(flat, FRAME, { x: 690, y: 300 })).toBe("turn");
      expect(hitRuler(flat, FRAME, { x: 720, y: 300 })).toBeNull();
      expect(hitRuler(flat, FRAME, { x: 400, y: 340 })).toBeNull();
      expect(hitRuler(flat, { ...FRAME, pxPerMm: 2 }, { x: 690, y: 300 })).toBeNull();
    });

    it("draws mm ticks only when they are far enough apart", () => {
      const ticks = (pxPerMm: number) =>
        rulerScene(pose, { ...FRAME, pxPerMm }).filter((p) => p.kind === "path").length - 1;
      expect(ticks(4)).toBe(151);
      expect(ticks(2)).toBe(31);
      expect(cleanPrimitives(rulerScene(pose, FRAME))).toHaveLength(rulerScene(pose, FRAME).length);
    });

    it("shows and hides per view, claims presses on itself, and moves when dragged", async () => {
      const h = harness([referenceRulerPlugin()]);
      await h.host.start();
      h.host.openView("v1", "doc");
      h.host.openView("v2", "doc");
      h.toolbar.get("reference-ruler/button")?.run("v1");
      expect(h.layers.isEmpty("v1")).toBe(false);
      expect(h.layers.isEmpty("v2")).toBe(true);
      const before = h.layers.overlayPrimitives("v1", FRAME)[0];
      expect(h.layers.press("v1", { x: 5, y: 5 }, FRAME)).toBeNull();
      const press = h.layers.press("v1", { x: 400, y: 300 }, FRAME);
      press?.move({ x: 450, y: 320 });
      press?.end();
      const after = h.layers.overlayPrimitives("v1", FRAME)[0];
      if (before?.kind !== "path" || after?.kind !== "path") throw new Error("no body");
      expect(after.points[0]!.x - before.points[0]!.x).toBeCloseTo(50);
      expect(after.points[0]!.y - before.points[0]!.y).toBeCloseTo(20);
      h.toolbar.get("reference-ruler/button")?.run("v1");
      expect(h.layers.isEmpty("v1")).toBe(true);
      h.toolbar.get("reference-ruler/button")?.run("v1");
      h.host.closeView("v1");
      await h.host.disable("reference-ruler");
      expect(h.host.liveResourceCount()).toBe(0);
    });

    it("turns about its centre when an end is dragged", async () => {
      const h = harness([referenceRulerPlugin()]);
      await h.host.start();
      h.host.openView("v1", "doc");
      h.toolbar.get("reference-ruler/button")?.run("v1");
      h.layers.overlayPrimitives("v1", FRAME);
      const press = h.layers.press("v1", { x: 690, y: 300 }, FRAME);
      press?.move({ x: 400, y: 590 });
      const body = h.layers.overlayPrimitives("v1", FRAME)[0];
      if (body?.kind !== "path") throw new Error("no body");
      // Turned a quarter: the long side now runs down the screen.
      expect(Math.abs(body.points[1]!.x - body.points[0]!.x)).toBeCloseTo(0);
      expect(Math.abs(body.points[1]!.y - body.points[0]!.y)).toBeCloseTo(600);
    });
  });

  describe("watermark", () => {
    it("decodes settings field by field, clamped", () => {
      expect(decodeWatermark("x")).toBe(DEFAULT_WATERMARK);
      expect(
        decodeWatermark({ text: "DRAFT", opacity: 5, x: -1, color: "red", enabled: true }),
      ).toEqual({
        ...DEFAULT_WATERMARK,
        text: "DRAFT",
        opacity: 1,
        x: 0,
        enabled: true,
      });
    });

    it("selects pages from a 1-based list, blank or unreadable meaning all", () => {
      expect([0, 1, 2, 3, 4].map((i) => pageSelected("", i))).toEqual([
        true,
        true,
        true,
        true,
        true,
      ]);
      expect([0, 1, 2, 3, 4].map((i) => pageSelected("1, 3-4", i))).toEqual([
        true,
        false,
        true,
        true,
        false,
      ]);
      expect([0, 1, 2].map((i) => pageSelected("3-2", i))).toEqual([false, true, true]);
      expect(pageSelected("first", 4)).toBe(true);
    });

    it("places its text relative to the page, in mm", () => {
      const on = { ...DEFAULT_WATERMARK, enabled: true, x: 0.25, y: 0.5 };
      expect(watermarkScene(on, PAGE)).toEqual([
        {
          kind: "text",
          at: { x: 52.5, y: 148.5 },
          text: "ENTWURF",
          fontSize: 30,
          color: on.color,
          opacity: on.opacity,
          rotationDeg: on.rotationDeg,
        },
      ]);
      expect(watermarkScene(DEFAULT_WATERMARK, PAGE)).toEqual([]);
      expect(watermarkScene({ ...on, text: "  " }, PAGE)).toEqual([]);
      expect(watermarkScene({ ...on, pages: "2" }, PAGE)).toEqual([]);
    });

    it("decorates every open view from saved settings and repaints when they change", async () => {
      const h = harness([referenceWatermarkPlugin()], {
        "reference-watermark": { settings: { enabled: true, text: "DRAFT" } },
      });
      await h.host.start();
      h.host.openView("v1", "doc");
      expect(h.layers.pagePrimitives("v1", PAGE)).toMatchObject([{ kind: "text", text: "DRAFT" }]);
      let repaints = 0;
      h.layers.subscribe("v1", () => repaints++);
      h.toolbar.get("reference-watermark/button")?.run("v1");
      const controls = h.dialogs[0]!.controls;
      const text = controls.find((control) => control.id === "text");
      if (text?.kind !== "text") throw new Error("no text control");
      text.change("ENTWURF");
      await settle();
      expect(repaints).toBe(1);
      expect(h.layers.pagePrimitives("v1", PAGE)).toMatchObject([{ text: "ENTWURF" }]);
      expect(h.data["reference-watermark"]?.settings).toMatchObject({
        text: "ENTWURF",
        enabled: true,
      });
      h.host.closeView("v1");
      await h.host.disable("reference-watermark");
      expect(h.dialogs[0]!.disposed).toBe(true);
      expect(h.host.liveResourceCount()).toBe(0);
    });
  });
});
