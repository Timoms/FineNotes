/**
 * `src/view/plugin-layer.ts` — the notebook view's paint layer for SDK
 * plugins. No DOM in this suite: the surface, the window and the canvas are
 * small recording fakes, and frames run when the test says so.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LayerRegistry } from "../../src/plugin-host/layers";
import { PluginHost } from "../../src/plugin-host/host";
import { type LayerGeometry, PluginLayer } from "../../src/view/plugin-layer";
import type { OverlayPress, PluginDefinition, ViewportOverlay } from "../../src/sdk";

type Listener = (event: FakePointer) => void;

interface FakePointer {
  pointerId: number;
  clientX: number;
  clientY: number;
  stopped: boolean;
  prevented: boolean;
  stopPropagation(): void;
  preventDefault(): void;
}

const pointer = (pointerId: number, clientX: number, clientY: number): FakePointer => ({
  pointerId,
  clientX,
  clientY,
  stopped: false,
  prevented: false,
  stopPropagation() {
    this.stopped = true;
  },
  preventDefault() {
    this.prevented = true;
  },
});

/** An event target that keeps its listeners, to fire them and count them. */
class Target {
  readonly listeners = new Map<string, Set<Listener>>();
  addEventListener(type: string, listener: Listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(listener);
  }
  removeEventListener(type: string, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }
  fire(type: string, event: FakePointer) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
  count(): number {
    return [...this.listeners.values()].reduce((sum, set) => sum + set.size, 0);
  }
}

/** A 2D context that records the calls the layer makes, by name. */
function recordingContext() {
  const calls: string[] = [];
  const texts: string[] = [];
  const context = new Proxy(
    {},
    {
      get:
        (_, name: string) =>
        (...args: unknown[]) => {
          calls.push(name);
          if (name === "fillText") texts.push(String(args[0]));
        },
      set: () => true,
    },
  );
  return { context, calls, texts };
}

const GEOMETRY: LayerGeometry = {
  width: 800,
  height: 600,
  pxPerMm: 2,
  pages: [
    { index: 0, count: 2, widthMm: 210, heightMm: 297, left: 10, top: 0 },
    { index: 1, count: 2, widthMm: 210, heightMm: 297, left: 10, top: 620 },
  ],
};

let frames: (() => void)[] = [];
const runFrames = () => {
  const pending = frames;
  frames = [];
  for (const frame of pending) frame();
};

beforeEach(() => {
  frames = [];
  vi.stubGlobal("window", {
    devicePixelRatio: 2,
    requestAnimationFrame: (callback: () => void) => frames.push(callback),
    cancelAnimationFrame: (id: number) => (frames[id - 1] = () => {}),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A host with one plugin whose overlay and decoration the test controls. */
async function setUp(overlay?: ViewportOverlay, decorate = false) {
  const registry = new LayerRegistry();
  const definition: PluginDefinition = {
    manifest: {
      id: "demo",
      name: "Demo",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["overlays", "decorations"],
    },
    create: () => ({
      activate: (context) => {
        context.onView((view) => {
          if (overlay) context.service("overlays").add(view, overlay);
          if (decorate) {
            context.service("decorations").add(view, {
              paint: (page) => [
                {
                  kind: "text",
                  at: { x: 10, y: 10 },
                  text: `page ${page.index + 1}`,
                  fontSize: 5,
                  color: "#000000",
                },
              ],
            });
          }
        });
      },
    }),
  };
  const host = new PluginHost({
    definitions: [definition],
    services: { overlays: registry.overlays, decorations: registry.decorations },
    report: () => {},
  });
  await host.start();
  const surface = new Target();
  const win = new Target();
  Object.assign(win, { getComputedStyle: () => ({ fontFamily: "Inter" }) });
  Object.assign(surface, {
    win,
    getBoundingClientRect: () => ({ left: 100, top: 50 }),
  });
  const drawn = recordingContext();
  let canvases = 0;
  let removed = 0;
  const createCanvas = () => {
    canvases++;
    return {
      width: 0,
      height: 0,
      getContext: () => drawn.context,
      remove: () => void removed++,
    } as unknown as HTMLCanvasElement;
  };
  const layer = new PluginLayer(
    createCanvas,
    surface as unknown as HTMLElement,
    registry,
    "v1",
    () => GEOMETRY,
  );
  return {
    host,
    layer,
    surface,
    win,
    drawn,
    canvases: () => canvases,
    removed: () => removed,
  };
}

describe("plugin paint layer", () => {
  it("makes no canvas and paints nothing while no plugin paints in the view", async () => {
    const { layer, canvases } = await setUp();
    layer.schedule();
    runFrames();
    expect(frames).toEqual([]);
    expect(canvases()).toBe(0);
  });

  it("paints decorations on every page on screen, and repaints once per frame", async () => {
    const { host, layer, drawn, canvases } = await setUp(undefined, true);
    host.openView("v1", "doc");
    layer.schedule();
    layer.schedule();
    expect(frames).toHaveLength(1);
    runFrames();
    expect(canvases()).toBe(1);
    expect(drawn.texts).toEqual(["page 1", "page 2"]);
    expect(drawn.calls.filter((call) => call === "clip")).toHaveLength(2);
  });

  it("clears the canvas once the last plugin stops painting", async () => {
    const { host, layer, drawn } = await setUp(undefined, true);
    host.openView("v1", "doc");
    runFrames();
    await host.disable("demo");
    drawn.texts.length = 0;
    layer.schedule();
    runFrames();
    expect(drawn.calls.at(-1)).toBe("clearRect");
    expect(drawn.texts).toEqual([]);
  });

  it("keeps a claimed press from the page and follows only its own pointer", async () => {
    const moves: { x: number; y: number }[] = [];
    let ended = 0;
    const claimed: OverlayPress = {
      move: (point) => void moves.push(point),
      end: () => void ended++,
    };
    const { host, surface, win } = await setUp({
      paint: () => [],
      press: (point) => (point.x < 100 ? claimed : null),
    });
    host.openView("v1", "doc");

    const missed = pointer(1, 400, 60);
    surface.fire("pointerdown", missed);
    expect(missed.stopped).toBe(false);
    expect(win.count()).toBe(0);

    const down = pointer(2, 150, 60);
    surface.fire("pointerdown", down);
    expect(down.stopped && down.prevented).toBe(true);
    win.fire("pointermove", pointer(3, 0, 0));
    win.fire("pointermove", pointer(2, 160, 70));
    expect(moves).toEqual([{ x: 60, y: 20 }]);
    win.fire("pointerup", pointer(2, 160, 70));
    expect(ended).toBe(1);
    expect(win.count()).toBe(0);
  });

  it("ends a held press and removes everything it added when destroyed", async () => {
    let ended = 0;
    const { host, layer, surface, win, removed } = await setUp({
      paint: () => [
        {
          kind: "path",
          points: [
            { x: 0, y: 0 },
            { x: 1, y: 1 },
          ],
          stroke: "#000000",
        },
      ],
      press: () => ({ move: () => {}, end: () => void ended++ }),
    });
    host.openView("v1", "doc");
    runFrames();
    surface.fire("pointerdown", pointer(1, 150, 60));
    expect(win.count()).toBe(3);
    layer.destroy();
    expect(ended).toBe(1);
    expect(win.count()).toBe(0);
    expect(surface.count()).toBe(0);
    expect(removed()).toBe(1);
  });
});
