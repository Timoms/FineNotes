/**
 * Reference Pen: a drawing tool contributed through the SDK, to prove the
 * `tools`, `storage` and `ui` services. A developer preview, off unless
 * "Reference plugins" is switched on in Settings → Advanced.
 *
 * It keeps a few presets (name, pen type, colour, width in mm). Its toolbar
 * item picks the active preset; tapping it again while it is in hand opens
 * its options: which preset, and that preset's pen type, colour and width.
 * The host's stroke pipeline does the writing — stylus pressure, smoothing
 * and palm rejection stay the host's, so the plugin never sees raw input.
 *
 * Imports nothing but the SDK.
 */

import type {
  Control,
  DrawingSettings,
  JsonValue,
  PenKind,
  PluginDefinition,
  ToolService,
  ValueStore,
} from "../../sdk";

export const PEN_PLUGIN_ID = "reference-pen";
const TOOL_ID = "reference-pen/pen";

export type PenPreset = { name: string; pen: PenKind; color: string; widthMm: number };
export type PenPresets = { active: number; presets: PenPreset[] };

const PEN_KINDS: readonly { id: PenKind; label: string }[] = [
  { id: "fountain", label: "Fountain pen" },
  { id: "ball", label: "Ballpoint" },
  { id: "brush", label: "Brush pen" },
  { id: "calligraphy", label: "Calligraphy" },
  { id: "highlighter", label: "Highlighter" },
];
const MIN_WIDTH_MM = 0.1;
const MAX_WIDTH_MM = 5;

export const DEFAULT_PRESETS: PenPresets = {
  active: 0,
  presets: [
    { name: "Ink", pen: "fountain", color: "#1f3a93", widthMm: 0.5 },
    { name: "Fineliner", pen: "ball", color: "#000000", widthMm: 0.3 },
    { name: "Marker", pen: "highlighter", color: "#ffd400", widthMm: 1.5 },
  ],
};

/** Read saved presets, repairing what can be repaired and falling back for the rest. */
export function decodePresets(saved: JsonValue): PenPresets {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return DEFAULT_PRESETS;
  const list = Array.isArray(saved.presets) ? saved.presets : [];
  const presets = DEFAULT_PRESETS.presets.map((fallback, index) =>
    decodePreset(list[index], fallback),
  );
  const active = typeof saved.active === "number" ? Math.trunc(saved.active) : 0;
  return { active: active >= 0 && active < presets.length ? active : 0, presets };
}

function decodePreset(saved: JsonValue | undefined, fallback: PenPreset): PenPreset {
  if (typeof saved !== "object" || saved === null || Array.isArray(saved)) return fallback;
  const pen = PEN_KINDS.find((kind) => kind.id === saved.pen)?.id ?? fallback.pen;
  const color =
    typeof saved.color === "string" && /^#[0-9a-f]{6}$/i.test(saved.color)
      ? saved.color.toLowerCase()
      : fallback.color;
  const name = typeof saved.name === "string" && saved.name.trim() ? saved.name : fallback.name;
  return { name, pen, color, widthMm: clampWidth(saved.widthMm, fallback.widthMm) };
}

function clampWidth(value: unknown, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_WIDTH_MM, Math.max(MIN_WIDTH_MM, value));
}

/** What the host writes with for the active preset. */
export function settingsOf(state: PenPresets): DrawingSettings {
  const preset = state.presets[state.active] ?? DEFAULT_PRESETS.presets[0];
  return { pen: preset.pen, color: preset.color, widthMm: preset.widthMm };
}

/** `state` with the active preset changed by `patch`. */
export function withActive(state: PenPresets, patch: Partial<PenPreset>): PenPresets {
  return {
    active: state.active,
    presets: state.presets.map((preset, index) =>
      index === state.active ? { ...preset, ...patch } : preset,
    ),
  };
}

/** The options popover: which preset, and the active preset's pen. */
export function optionControls(store: ValueStore<PenPresets>): Control[] {
  const active = () => store.get().presets[store.get().active];
  const change = (patch: Partial<PenPreset>) => store.set(withActive(store.get(), patch));
  return [
    {
      kind: "select",
      id: "preset",
      label: "Preset",
      choices: store
        .get()
        .presets.map((preset, index) => ({ id: String(index), label: preset.name })),
      read: () => String(store.get().active),
      change: (value) => store.set({ ...store.get(), active: Number(value) }),
    },
    {
      kind: "submenu",
      id: "preset-options",
      label: "Preset options",
      children: [
        {
          kind: "select",
          id: "pen",
          label: "Pen type",
          choices: PEN_KINDS,
          read: () => active().pen,
          change: (value) => change({ pen: value as PenKind }),
        },
        {
          kind: "color",
          id: "color",
          label: "Colour",
          read: () => active().color,
          change: (value) => change({ color: value.toLowerCase() }),
        },
        {
          kind: "number",
          id: "width",
          label: "Width (mm)",
          min: MIN_WIDTH_MM,
          max: MAX_WIDTH_MM,
          step: 0.1,
          read: () => active().widthMm,
          change: (value) => change({ widthMm: clampWidth(value, active().widthMm) }),
        },
      ],
    },
  ];
}

export function referencePenPlugin(): PluginDefinition {
  return {
    manifest: {
      id: PEN_PLUGIN_ID,
      name: "Reference pen",
      category: "Developer examples",
      icon: "pen-tool",
      version: "0.1.0",
      api: "^0.2.0",
      capabilities: ["commands", "ui", "tools", "storage"],
    },
    create: () => ({
      activate: async (context) => {
        const tools: ToolService = context.service("tools");
        const store = await context
          .service("storage")
          .open("presets", DEFAULT_PRESETS, decodePresets);
        tools.registerDrawing({
          id: TOOL_ID,
          label: "Reference pen",
          settings: () => settingsOf(store.get()),
          options: () => optionControls(store),
        });
        // A preset edited while the pen is in hand takes effect at once.
        store.subscribe(() => tools.refresh(TOOL_ID));
        context.service("commands").register({
          id: "reference-pen/pick",
          label: "Pick the reference pen",
          available: (view) => view !== null,
          run: (view) => {
            if (view) tools.select(view, TOOL_ID);
          },
        });
        context.service("ui").toolbar({
          id: "reference-pen/button",
          label: "Reference pen",
          icon: "pen-tool",
          action: { tool: TOOL_ID },
        });
      },
    }),
  };
}
