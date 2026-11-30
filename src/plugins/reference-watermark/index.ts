/**
 * Reference Watermark: a text such as "ENTWURF" across the pages, to prove
 * the `decorations` and `storage` services — page-relative placement that
 * follows scroll and zoom, with settings that persist. A developer preview,
 * off unless "Reference plugins" is switched on in Settings → Advanced.
 *
 * Global settings are defaults; a notebook may keep its own override in the
 * host companion file. Export and print require an explicit opt-in.
 *
 * Imports nothing but the SDK.
 */

import type {
  Control,
  DocumentValueStore,
  JsonValue,
  LayerHandle,
  PageInfo,
  PaintPrimitive,
  PluginDefinition,
  ValueStore,
} from "../../sdk";
import { isPluginHostError } from "../../sdk";

export const WATERMARK_PLUGIN_ID = "reference-watermark";

export type WatermarkSettings = {
  enabled: boolean;
  text: string;
  /** Which pages, 1-based: "" for every page, or a list such as "1, 3-5". */
  pages: string;
  /** The text's centre, as fractions of the page's width and height. */
  x: number;
  y: number;
  rotationDeg: number;
  fontSizeMm: number;
  color: string;
  opacity: number;
  includeInExport: boolean;
};

export const DEFAULT_WATERMARK: WatermarkSettings = {
  enabled: false,
  text: "ENTWURF",
  pages: "",
  x: 0.5,
  y: 0.5,
  rotationDeg: -35,
  fontSizeMm: 30,
  color: "#c0392b",
  opacity: 0.18,
  includeInExport: false,
};

const LIMITS = {
  x: [0, 1],
  y: [0, 1],
  rotationDeg: [-180, 180],
  fontSizeMm: [4, 120],
  opacity: [0.05, 1],
} as const;

/** Read saved settings, field by field: a bad field falls back on its own. */
export function decodeWatermark(saved: JsonValue): WatermarkSettings {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return DEFAULT_WATERMARK;
  const out: WatermarkSettings = { ...DEFAULT_WATERMARK };
  if (typeof saved.enabled === "boolean") out.enabled = saved.enabled;
  if (typeof saved.includeInExport === "boolean") out.includeInExport = saved.includeInExport;
  if (typeof saved.text === "string") out.text = saved.text.slice(0, 200);
  if (typeof saved.pages === "string") out.pages = saved.pages;
  if (typeof saved.color === "string" && /^#[0-9a-f]{6}$/i.test(saved.color))
    out.color = saved.color;
  for (const key of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const value = saved[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      const [min, max] = LIMITS[key];
      out[key] = Math.min(max, Math.max(min, value));
    }
  }
  return out;
}

/**
 * Whether the 0-based page `index` is in `spec` ("" or anything without a
 * single page number in it means every page).
 */
export function pageSelected(spec: string, index: number): boolean {
  const number = index + 1;
  let any = false;
  for (const part of spec.split(",")) {
    const range = /^\s*(\d+)\s*(?:-\s*(\d+)\s*)?$/.exec(part);
    if (!range) continue;
    any = true;
    const from = Number(range[1]);
    const to = range[2] === undefined ? from : Number(range[2]);
    if (number >= Math.min(from, to) && number <= Math.max(from, to)) return true;
  }
  return !any;
}

/** The watermark on one page, in page mm. */
export function watermarkScene(settings: WatermarkSettings, page: PageInfo): PaintPrimitive[] {
  if (!settings.enabled || !settings.text.trim() || !pageSelected(settings.pages, page.index)) {
    return [];
  }
  return [
    {
      kind: "text",
      at: { x: settings.x * page.widthMm, y: settings.y * page.heightMm },
      text: settings.text,
      fontSize: settings.fontSizeMm,
      color: settings.color,
      opacity: settings.opacity,
      rotationDeg: settings.rotationDeg,
    },
  ];
}

function settingControls(
  store: Pick<ValueStore<WatermarkSettings>, "get" | "set">,
  document?: DocumentValueStore<WatermarkSettings>,
): Control[] {
  const read = <K extends keyof WatermarkSettings>(key: K) => store.get()[key];
  const change = (patch: Partial<WatermarkSettings>) => store.set({ ...store.get(), ...patch });
  const number = (key: keyof typeof LIMITS, label: string, step: number): Control => ({
    kind: "number",
    id: key,
    label,
    min: LIMITS[key][0],
    max: LIMITS[key][1],
    step,
    read: () => read(key),
    change: (value) => change({ [key]: value }),
  });
  return [
    ...(document
      ? [
          {
            kind: "toggle" as const,
            id: "document",
            label: "Use settings for this notebook",
            read: () => document.hasOverride,
            change: (enabled: boolean) =>
              enabled
                ? document.setUndoable(store.get(), document.revision)
                : document.clear(document.revision),
          },
        ]
      : []),
    {
      kind: "toggle",
      id: "enabled",
      label: "Show the watermark",
      read: () => read("enabled"),
      change: (value) => change({ enabled: value }),
    },
    {
      kind: "text",
      id: "text",
      label: "Text",
      read: () => read("text"),
      change: (value) => change({ text: value }),
    },
    {
      kind: "text",
      id: "pages",
      label: "Pages (blank for all, or e.g. 1, 3-5)",
      read: () => read("pages"),
      change: (value) => change({ pages: value }),
    },
    {
      kind: "group",
      id: "placement",
      label: "Placement",
      children: [
        number("x", "Across the page", 0.01),
        number("y", "Down the page", 0.01),
        number("rotationDeg", "Rotation (degrees)", 1),
        number("fontSizeMm", "Font size (mm)", 1),
      ],
    },
    {
      kind: "group",
      id: "look",
      label: "Look",
      children: [
        {
          kind: "color",
          id: "color",
          label: "Colour",
          read: () => read("color"),
          change: (value) => change({ color: value }),
        },
        number("opacity", "Opacity", 0.05),
      ],
    },
    {
      kind: "toggle",
      id: "export",
      label: "Include in print and PDF export",
      read: () => read("includeInExport"),
      change: (value) => change({ includeInExport: value }),
    },
  ];
}

export function referenceWatermarkPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "both",
      open: async ({ storage, document }) => {
        const global = await storage.open("settings", DEFAULT_WATERMARK, decodeWatermark);
        if (!document) return settingControls(global);
        const local = await document.storage.open(
          document.view,
          "settings",
          DEFAULT_WATERMARK,
          decodeWatermark,
        );
        return settingControls(
          {
            get: () => (local.hasOverride ? local.get() : global.get()),
            set: (value) => local.setUndoable(value, local.revision),
          },
          local,
        );
      },
    },
    manifest: {
      id: WATERMARK_PLUGIN_ID,
      name: "Reference watermark",
      category: "Developer examples",
      icon: "stamp",
      version: "0.1.0",
      api: "^0.2.0",
      capabilities: ["commands", "ui", "decorations", "storage", "documentStorage"],
    },
    create: () => ({
      activate: async (context) => {
        const ui = context.service("ui");
        const decorations = context.service("decorations");
        const documents = context.service("documentStorage");
        const store = await context
          .service("storage")
          .open("settings", DEFAULT_WATERMARK, decodeWatermark);
        const layers = new Set<LayerHandle>();
        const perView = new Map<string, DocumentValueStore<WatermarkSettings>>();
        const controlsFor = (view: { id: string } | null) => {
          if (!view) return settingControls(store);
          const document = perView.get(view.id);
          if (!document)
            return [
              {
                kind: "note" as const,
                id: "loading",
                text: "Notebook settings are loading. Open this menu again in a moment.",
              },
            ];
          return settingControls(
            {
              get: () => (document.hasOverride ? document.get() : store.get()),
              set: (next) => document.setUndoable(next, document.revision),
            },
            document,
          );
        };
        context.onView(async (view) => {
          let document: DocumentValueStore<WatermarkSettings>;
          try {
            document = await documents.open(view, "settings", DEFAULT_WATERMARK, decodeWatermark);
          } catch (error) {
            if (isPluginHostError(error, "StaleContext") || isPluginHostError(error, "Unsupported"))
              return;
            throw error;
          }
          perView.set(view.id, document);
          view.resources.add({ dispose: () => perView.delete(view.id) });
          const layer = decorations.add(view, {
            targets: ["screen", "thumbnail", "export", "print"],
            paint: (page, target) => {
              const settings = document.hasOverride ? document.get() : store.get();
              if ((target === "export" || target === "print") && !settings.includeInExport) {
                return [];
              }
              return watermarkScene(settings, page);
            },
          });
          layers.add(layer);
          view.resources.add({ dispose: () => layers.delete(layer) });
          document.subscribe(() => layer.invalidate());
        });
        store.subscribe(() => {
          for (const layer of layers) layer.invalidate();
        });
        context.service("commands").register({
          id: "reference-watermark/settings",
          label: "Watermark settings",
          run: () => {
            ui.openDialog(null, "Watermark", settingControls(store));
          },
        });
        context.service("commands").register({
          id: "reference-watermark/notebook-settings",
          label: "Watermark settings for this notebook",
          available: (view) => view !== null && perView.has(view.id),
          run: (view) => {
            if (view) ui.openDialog(view, "Watermark", controlsFor(view));
          },
        });
        // From the palette there is no control to attach to, so the command
        // opens a dialog; the toolbar item unfolds the same controls below it.
        context.service("ui").toolbar({
          id: "reference-watermark/button",
          label: "Watermark",
          icon: "stamp",
          action: { menu: (view) => controlsFor(view) },
        });
      },
    }),
  };
}
