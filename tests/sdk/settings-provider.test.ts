import { expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { storageProvider } from "../../src/plugin-host/storage";
import { preferenceProvider } from "../../src/plugin-host/preferences";
import { stickersPlugin } from "../../src/plugins/stickers";
import { calculatorPlugin } from "../../src/plugins/calculator";
import { imagesPlugin } from "../../src/plugins/images";
import { notebookExportPlugin } from "../../src/plugins/notebook-export";
import { eraserPlugin } from "../../src/plugins/eraser";
import { selectionPlugin } from "../../src/plugins/selection";
import { textPlugin } from "../../src/plugins/text";
import { shapePlugin } from "../../src/plugins/shape";
import { rulerPlugin } from "../../src/plugins/ruler";
import { penPlugin } from "../../src/plugins/pen";
import { referenceWatermarkPlugin } from "../../src/plugins/reference-watermark";
import type { JsonValue, DocumentStorageService } from "../../src/sdk";

it("keeps pen settings available and persistent while disabled", async () => {
  const saved: Record<string, unknown> = {
    drawAndHold: false,
    pressureWidth: true,
    handwritingCleanup: false,
    savedPens: [{ name: "Preserve" }],
  };
  const host = new PluginHost({
    definitions: [penPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("pen");
  const pressure = page.controls.find((control) => control.id === "pressure");
  if (pressure?.kind !== "toggle") throw new Error("Missing pressure control");
  expect(pressure.read()).toBe(true);
  await pressure.change(false);
  await page.dispose();
  const reopened = await host.openSettings("pen");
  const persisted = reopened.controls.find((control) => control.id === "pressure");
  if (persisted?.kind !== "toggle") throw new Error("Missing pressure control");
  expect(persisted.read()).toBe(false);
  expect(saved.savedPens).toEqual([{ name: "Preserve" }]);
  await reopened.dispose();
  await host.dispose();
});

it("keeps pen and highlighter preferences in their existing keys", async () => {
  const saved: Record<string, unknown> = {
    penCursor: "crosshair",
    barrelButton: "pan",
    highlighterAlpha: 0.35,
    straightHighlighter: true,
  };
  const host = new PluginHost({
    definitions: [penPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("pen");
  const cursor = page.controls.find((control) => control.id === "cursor");
  const alpha = page.controls.find((control) => control.id === "highlighter-opacity");
  if (cursor?.kind !== "select" || alpha?.kind !== "number")
    throw new Error("Missing pen controls");
  expect(cursor.read()).toBe("crosshair");
  expect(alpha.read()).toBe(35);
  await cursor.change("arrow");
  await alpha.change(55);
  expect(saved).toMatchObject({
    penCursor: "arrow",
    barrelButton: "pan",
    highlighterAlpha: 0.55,
    straightHighlighter: true,
  });
  await expect(alpha.change(200)).rejects.toMatchObject({ code: "InvalidInput" });
  await page.dispose();
  await host.dispose();
});

it("keeps ruler calibration when editing settings while disabled", async () => {
  const saved: Record<string, unknown> = {
    ruler: { kind: "triangle", theme: "dark", unit: "inch", degreeSnap: 30, scale: 2.5 },
  };
  const host = new PluginHost({
    definitions: [rulerPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("ruler");
  const snap = page.controls.find((control) => control.id === "degreeSnap");
  if (snap?.kind !== "select") throw new Error("Missing rotation snapping");
  expect(snap.read()).toBe("30");
  expect(() => snap.change("90")).toThrow();
  await snap.change("5");
  expect(saved.ruler).toEqual({
    kind: "triangle",
    theme: "dark",
    unit: "inch",
    degreeSnap: 5,
    scale: 2.5,
  });
  await page.dispose();
  const reopened = await host.openSettings("ruler");
  const persisted = reopened.controls.find((control) => control.id === "degreeSnap");
  if (persisted?.kind !== "select") throw new Error("Missing rotation snapping");
  expect(persisted.read()).toBe("5");
  await reopened.dispose();
  await host.dispose();
});

it("keeps arrowheads and saved shape preferences across disabled settings sessions", async () => {
  const saved: Record<string, unknown> = {
    penAutoShape: true,
    shapeStyle: { fill: "soft", dash: "dot", round: true, heads: { start: "filled", end: "open" } },
    shapeColor: "#123456",
  };
  const host = new PluginHost({
    definitions: [shapePlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("shape");
  const fill = page.controls.find((control) => control.id === "fill");
  const auto = page.controls.find((control) => control.id === "auto-shape");
  if (fill?.kind !== "select" || auto?.kind !== "toggle") throw new Error("Missing shape controls");
  expect(fill.read()).toBe("soft");
  expect(auto.read()).toBe(true);
  expect(() => fill.change("invalid")).toThrow();
  await fill.change("solid");
  await auto.change(false);
  expect(saved).toMatchObject({
    penAutoShape: false,
    shapeColor: "#123456",
    shapeStyle: {
      fill: "solid",
      dash: "dot",
      round: true,
      heads: { start: "filled", end: "open" },
    },
  });
  await page.dispose();
  const reopened = await host.openSettings("shape");
  const persisted = reopened.controls.find((control) => control.id === "fill");
  if (persisted?.kind !== "select") throw new Error("Missing fill");
  expect(persisted.read()).toBe("solid");
  await reopened.dispose();
  await host.dispose();
});

it("preserves text style and hint state when editing disabled-plugin settings", async () => {
  const saved: Record<string, unknown> = {
    textStyle: { color: "#123456", fontSize: 28, italic: true, font: "serif" },
    textDragSize: true,
    textToolPinned: false,
    textHintShown: 3,
    textHintDismissed: true,
  };
  const host = new PluginHost({
    definitions: [textPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("text");
  const size = page.controls.find((control) => control.id === "font-size");
  const bold = page.controls.find((control) => control.id === "bold");
  if (size?.kind !== "number" || bold?.kind !== "toggle") throw new Error("Missing text controls");
  expect(size.read()).toBe(28);
  await size.change(35);
  await bold.change(true);
  expect(saved.textStyle).toMatchObject({
    color: "#123456",
    fontSize: 35,
    italic: true,
    font: "serif",
    bold: true,
  });
  expect(saved).toMatchObject({ textHintShown: 3, textHintDismissed: true, textDragSize: true });
  expect(() => size.change(500)).toThrow();
  await page.dispose();
  const reopened = await host.openSettings("text");
  const persisted = reopened.controls.find((control) => control.id === "font-size");
  if (persisted?.kind !== "number") throw new Error("Missing font size");
  expect(persisted.read()).toBe(35);
  await reopened.dispose();
  await host.dispose();
});

it("preserves legacy selection filters and defaults newly supported content to included", async () => {
  const saved: Record<string, unknown> = {
    lassoMode: "lines",
    lassoFilter: { handwriting: false },
  };
  const host = new PluginHost({
    definitions: [selectionPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("selection");
  const [method, ink, images] = page.controls;
  if (method.kind !== "select" || ink.kind !== "toggle" || images.kind !== "toggle")
    throw new Error("Missing selection controls");
  expect(method.read()).toBe("lines");
  expect(ink.read()).toBe(false);
  expect(images.read()).toBe(true);
  await images.change(false);
  await method.change("rect");
  expect(saved.lassoMode).toBe("rect");
  expect(saved.lassoFilter).toMatchObject({
    handwriting: false,
    images: false,
    shapes: true,
    graphs: true,
  });
  await page.dispose();
  await host.dispose();
});

it("preserves eraser settings while disabled and rejects invalid sizes", async () => {
  const saved: Record<string, unknown> = {
    eraserMode: "ruled",
    eraserSize: 37,
    eraserFilter: "pen",
  };
  const host = new PluginHost({
    definitions: [eraserPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("eraser");
  const [mode, size, filter] = page.controls;
  if (mode.kind !== "select" || size.kind !== "number" || filter.kind !== "select")
    throw new Error("Missing eraser controls");
  expect([mode.read(), size.read(), filter.read()]).toEqual(["ruled", 37, "pen"]);
  await mode.change("stroke");
  await filter.change("all");
  await size.change(48);
  await expect(size.change(Number.NaN)).rejects.toMatchObject({ code: "InvalidInput" });
  expect(saved).toEqual({ eraserMode: "stroke", eraserSize: 48, eraserFilter: "all" });
  await page.dispose();
  await host.dispose();
});

it("changes calculator preferences without discarding history or window state", async () => {
  const saved: Record<string, unknown> = {
    calculatorInkHeight: 11,
    calculator: {
      prefs: { angle: "deg", fractions: true, base: 16, tab: "bases" },
      history: { "Saved.notebook.md": { entries: [{ expr: "1+1", result: "2" }], at: 123 } },
      windows: { "Saved.notebook.md": { x: 10, y: 20, w: 320, h: 240 } },
    },
  };
  const host = new PluginHost({
    definitions: [calculatorPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key],
        write: async (key, value) => {
          saved[key] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings("calculator");
  const angle = page.controls[0];
  const height = page.controls[2];
  if (angle.kind !== "select" || height.kind !== "number")
    throw new Error("Missing calculator controls");
  expect(height.read()).toBe(11);
  await angle.change("rad");
  const before = JSON.parse(JSON.stringify(saved.calculator));
  expect(before.history["Saved.notebook.md"].entries).toHaveLength(1);
  expect(before.windows["Saved.notebook.md"].x).toBe(10);
  const fractions = page.controls[1];
  if (fractions.kind !== "toggle") throw new Error("Missing fractions control");
  await fractions.change(false);
  expect(saved.calculator).toMatchObject({
    ...before,
    prefs: { ...before.prefs, fractions: false },
  });
  await expect(height.change(99)).rejects.toMatchObject({ code: "InvalidInput" });
  expect(saved.calculatorInkHeight).toBe(11);
  await page.dispose();
  await host.dispose();
});

it.each([
  ["images", imagesPlugin, "imagesFolder"],
  ["notebook-export", notebookExportPlugin, "exportsFolder"],
] as const)("preserves and edits the %s folder while disabled", async (id, definition, key) => {
  const saved: Record<string, unknown> = { [key]: "Existing folder" };
  const host = new PluginHost({
    definitions: [definition()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (name) => saved[name],
        write: async (name, value) => {
          saved[name] = value;
        },
      }),
    },
    report: () => {},
  });
  const page = await host.openSettings(id);
  const folder = page.controls[0];
  if (folder.kind !== "text") throw new Error("Missing folder setting");
  expect(folder.read()).toBe("Existing folder");
  await folder.change("New folder/");
  expect(saved[key]).toBe("New folder");
  await page.dispose();
  await host.dispose();
});

it("edits existing sticker preferences while disabled without resetting favourites", async () => {
  const saved = { stickerFolder: "Existing stickers", stickerFavorites: ["builtin:star"] };
  const host = new PluginHost({
    definitions: [stickersPlugin()],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      preferences: preferenceProvider({
        read: (key) => saved[key as keyof typeof saved],
        write: async (key, value) => {
          Object.assign(saved, { [key]: value });
        },
      }),
    },
    report: () => {},
  });
  const first = await host.openSettings("stickers");
  const folder = first.controls[0];
  if (folder.kind !== "text") throw new Error("Missing folder control");
  expect(folder.read()).toBe("Existing stickers");
  await folder.change(" New stickers/ ");
  await first.dispose();
  const second = await host.openSettings("stickers");
  const reopened = second.controls[0];
  if (reopened.kind !== "text") throw new Error("Missing folder control");
  expect(reopened.read()).toBe("New stickers");
  expect(saved.stickerFavorites).toEqual(["builtin:star"]);
  await second.dispose();
  await host.dispose();
});

it("opens disabled-plugin settings, persists values and revokes writes on close", async () => {
  const saved = new Map<string, JsonValue>();
  const definition = referenceWatermarkPlugin();
  const create = vi.spyOn(definition, "create");
  const host = new PluginHost({
    definitions: [definition],
    isEnabled: () => false,
    services: {
      storage: storageProvider({
        read: (id, key) => saved.get(`${id}/${key}`),
        write: async (id, key, value) => {
          saved.set(`${id}/${key}`, value);
        },
      }),
    },
    report: () => {},
  });
  await host.start();
  expect(host.status(definition.manifest.id)?.hasSettings).toBe(true);
  const first = await host.openSettings(definition.manifest.id);
  const text = first.controls.find((control) => control.kind === "text");
  if (text?.kind !== "text") throw new Error("Missing text setting");
  await text.change("Remember me");
  await first.dispose();
  await expect(text.change("late")).rejects.toMatchObject({ code: "StaleContext" });
  const second = await host.openSettings(definition.manifest.id);
  const reloaded = second.controls.find((control) => control.kind === "text");
  if (reloaded?.kind !== "text") throw new Error("Missing text setting");
  expect(reloaded.read()).toBe("Remember me");
  expect(create).not.toHaveBeenCalled();
  expect(host.status(definition.manifest.id)?.state).toBe("disabled");
  await second.dispose();
  await host.dispose();
  expect(host.liveResourceCount()).toBe(0);
});

it("waits for document settings and cancels their resources when the notebook changes", async () => {
  let signal: AbortSignal | undefined;
  const definition = referenceWatermarkPlugin();
  definition.settings = {
    scope: "document",
    open: async (context) => {
      signal = context.resources.signal;
      await Promise.resolve();
      return [{ kind: "note", id: "document", text: context.document!.view.document }];
    },
  };
  const host = new PluginHost({
    definitions: [definition],
    isEnabled: () => false,
    services: {
      storage: storageProvider({ read: () => undefined, write: async () => {} }),
      documentStorage: () => ({}) as DocumentStorageService,
    },
    report: () => {},
  });
  await expect(host.openSettings(definition.manifest.id)).rejects.toMatchObject({
    code: "Unsupported",
  });
  host.openView("view", "first");
  const session = await host.openSettings(definition.manifest.id, "view");
  expect(session.controls).toEqual([{ kind: "note", id: "document", text: "first" }]);
  host.changeViewDocument("view", "second");
  await session.dispose();
  expect(signal?.aborted).toBe(true);
  await host.dispose();
});
