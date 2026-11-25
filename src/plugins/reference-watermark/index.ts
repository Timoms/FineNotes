/**
 * Reference Watermark: a text such as "ENTWURF" across the pages, to prove
 * the `decorations` and `storage` services — page-relative placement that
 * follows scroll and zoom, with settings that persist. A developer preview,
 * off unless "Reference plugins" is switched on in Settings → Advanced.
 *
 * The settings are global (every notebook). Whether the watermark goes into
 * print and PDF export is saved, but the host does not export decorations
 * yet, so for now it is shown on screen only (see PLUGIN_SDK_SPEC.md).
 *
 * Imports nothing but the SDK.
 */

import type {
  Control,
  JsonValue,
  LayerHandle,
  PageInfo,
  PaintPrimitive,
  PluginDefinition,
  ValueStore,
} from "../../sdk";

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

function settingControls(store: ValueStore<WatermarkSettings>): Control[] {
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
    {
      kind: "markdown",
      id: "export-note",
      markdown:
        "FineNotes does not export plugin decorations yet: this choice is saved and takes " +
        "effect when it does. For now the watermark shows on screen only.",
    },
  ];
}

export function referenceWatermarkPlugin(): PluginDefinition {
  return {
    manifest: {
      id: WATERMARK_PLUGIN_ID,
      name: "Reference watermark",
      version: "0.1.0",
      api: "^0.1.0",
      capabilities: ["commands", "ui", "decorations", "storage"],
    },
    create: () => ({
      activate: async (context) => {
        const ui = context.service("ui");
        const decorations = context.service("decorations");
        const store = await context
          .service("storage")
          .open("settings", DEFAULT_WATERMARK, decodeWatermark);
        const layers = new Set<LayerHandle>();
        context.onView((view) => {
          const layer = decorations.add(view, {
            paint: (page) => watermarkScene(store.get(), page),
          });
          layers.add(layer);
          view.resources.add({ dispose: () => layers.delete(layer) });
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
        // From the palette there is no control to attach to, so the command
        // opens a dialog; the toolbar item unfolds the same controls below it.
        context.service("ui").toolbar({
          id: "reference-watermark/button",
          label: "Watermark",
          icon: "stamp",
          action: { menu: () => settingControls(store) },
        });
      },
    }),
  };
}
