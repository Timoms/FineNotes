/**
 * The `preferences` capability: FineNotes settings reserved for one built-in
 * plugin. The settings keep their keys, shapes and settings-tab rows; the
 * host decides who may read and write each one.
 *
 * Pure: no DOM, no Obsidian.
 */

import { parseCalculatorData } from "../sdk/calculator-engine/calculator-store";
import { DEFAULT_ERASER_SIZE, DEFAULT_HIGHLIGHTER_ALPHA } from "../constants";
import { penCursorStyleOf } from "../view/pen-cursor";
import { lassoFilterOf } from "../canvas/lasso";
import { sanitizeTextStyle } from "../model/text-style";
import { readShapeToolStyle } from "../model/shape-style";
import { parseRulerSettings } from "../view/ruler";
import { savedPensOf, savedPenOf } from "../model/saved-pens";
import { stickerFolderOf } from "../sdk/stickers";
import { PluginHostError } from "../sdk/errors";
import type { PreferenceKey, PreferenceMap, PreferenceService } from "../sdk/content";
import type { PluginId } from "../sdk/types";
import type { PluginSession } from "./host";

interface Reservation<K extends PreferenceKey> {
  readonly plugin: PluginId;
  /** Whether the plugin may write it, not only read it. */
  readonly writable: boolean;
  /** The stored value as the plugin sees it; tolerates anything stored. */
  readonly decode: (stored: unknown) => PreferenceMap[K];
  /** Whether a value the plugin writes is acceptable. */
  readonly accepts: (value: unknown) => boolean;
}

const stringList = (stored: unknown): string[] =>
  Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : [];

const storedString = (stored: unknown): string => (typeof stored === "string" ? stored : "");

/** Which plugin may use each preference, and how. */
export const RESERVED_PREFERENCES: { readonly [K in PreferenceKey]: Reservation<K> } = {
  savedPens: {
    plugin: "pen",
    writable: true,
    decode: savedPensOf,
    accepts: (value) =>
      Array.isArray(value) && value.length <= 8 && value.every((pen) => savedPenOf(pen) !== null),
  },
  lastPen: { plugin: "pen", writable: false, decode: savedPenOf, accepts: () => false },
  recentColors: {
    plugin: "pen",
    writable: true,
    decode: stringList,
    accepts: (value) =>
      Array.isArray(value) &&
      value.every((color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)),
  },
  customColors: { plugin: "pen", writable: false, decode: stringList, accepts: () => false },
  penCursor: {
    plugin: "pen",
    writable: true,
    decode: penCursorStyleOf,
    accepts: (value) => value === "ink" || value === "crosshair" || value === "arrow",
  },
  barrelButton: {
    plugin: "pen",
    writable: true,
    decode: (value) => (value === "lasso" || value === "pan" || value === "none" ? value : "erase"),
    accepts: (value) =>
      value === "erase" || value === "lasso" || value === "pan" || value === "none",
  },
  highlighterAlpha: {
    plugin: "pen",
    writable: true,
    decode: (value) =>
      typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1
        ? value
        : DEFAULT_HIGHLIGHTER_ALPHA,
    accepts: (value) =>
      typeof value === "number" && Number.isFinite(value) && value >= 0.1 && value <= 1,
  },
  straightHighlighter: {
    plugin: "pen",
    writable: true,
    decode: (value) => (typeof value === "boolean" ? value : true),
    accepts: (value) => typeof value === "boolean",
  },
  drawAndHold: {
    plugin: "pen",
    writable: true,
    decode: (value) => (typeof value === "boolean" ? value : true),
    accepts: (value) => typeof value === "boolean",
  },
  pressureWidth: {
    plugin: "pen",
    writable: true,
    decode: (value) => value === true,
    accepts: (value) => typeof value === "boolean",
  },
  handwritingCleanup: {
    plugin: "pen",
    writable: true,
    decode: (value) => value === true,
    accepts: (value) => typeof value === "boolean",
  },
  ruler: {
    plugin: "ruler",
    writable: true,
    decode: parseRulerSettings,
    accepts: (value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return false;
      const raw = value as Record<string, unknown>;
      return (
        ["ruler", "triangle", "protractor"].includes(String(raw.kind)) &&
        ["clear", "light", "dark", "school"].includes(String(raw.theme)) &&
        ["cm", "inch"].includes(String(raw.unit)) &&
        ["off", 5, 15, 30, 45].includes(raw.degreeSnap as never) &&
        typeof raw.scale === "number" &&
        Number.isFinite(raw.scale) &&
        raw.scale >= 0.5 &&
        raw.scale <= 4
      );
    },
  },
  shapeStyle: {
    plugin: "shape",
    writable: true,
    decode: readShapeToolStyle,
    accepts: (value) => typeof value === "object" && value !== null && !Array.isArray(value),
  },
  penAutoShape: {
    plugin: "shape",
    writable: true,
    decode: (value) => value === true,
    accepts: (value) => typeof value === "boolean",
  },
  textStyle: {
    plugin: "text",
    writable: true,
    decode: sanitizeTextStyle,
    accepts: (value) =>
      typeof value === "object" &&
      value !== null &&
      !Array.isArray(value) &&
      Number.isFinite((value as { fontSize?: unknown }).fontSize) &&
      typeof (value as { color?: unknown }).color === "string",
  },
  textToolPinned: {
    plugin: "text",
    writable: true,
    decode: (value) => value === true,
    accepts: (value) => typeof value === "boolean",
  },
  textDragSize: {
    plugin: "text",
    writable: true,
    decode: (value) => value === true,
    accepts: (value) => typeof value === "boolean",
  },
  lassoMode: {
    plugin: "selection",
    writable: true,
    decode: (value) =>
      value === "rect" || value === "lines" || value === "single" ? value : "freehand",
    accepts: (value) =>
      value === "freehand" || value === "rect" || value === "lines" || value === "single",
  },
  lassoFilter: {
    plugin: "selection",
    writable: true,
    decode: lassoFilterOf,
    accepts: (value) =>
      typeof value === "object" &&
      value !== null &&
      Object.entries(lassoFilterOf({})).every(
        ([key]) => typeof (value as Record<string, unknown>)[key] === "boolean",
      ),
  },
  eraserMode: {
    plugin: "eraser",
    writable: true,
    decode: (value) => (value === "stroke" || value === "ruled" ? value : "standard"),
    accepts: (value) => value === "standard" || value === "stroke" || value === "ruled",
  },
  eraserSize: {
    plugin: "eraser",
    writable: true,
    decode: (value) =>
      typeof value === "number" && Number.isFinite(value) && value > 0
        ? value
        : DEFAULT_ERASER_SIZE,
    accepts: (value) =>
      typeof value === "number" && Number.isFinite(value) && value >= 4 && value <= 80,
  },
  eraserFilter: {
    plugin: "eraser",
    writable: true,
    decode: (value) => (value === "highlighter" || value === "pen" ? value : "all"),
    accepts: (value) => value === "all" || value === "highlighter" || value === "pen",
  },
  calculatorInkHeight: {
    plugin: "calculator",
    writable: true,
    decode: (value) =>
      typeof value === "number" && Number.isFinite(value) ? Math.min(16, Math.max(4, value)) : 8,
    accepts: (value) =>
      typeof value === "number" && Number.isFinite(value) && value >= 4 && value <= 16,
  },
  imagesFolder: {
    plugin: "images",
    writable: true,
    decode: storedString,
    accepts: (value) => typeof value === "string" && value.length <= 4096,
  },
  exportsFolder: {
    plugin: "notebook-export",
    writable: true,
    decode: storedString,
    accepts: (value) => typeof value === "string" && value.length <= 4096,
  },
  stickerFolder: {
    plugin: "stickers",
    writable: true,
    decode: (stored) => stickerFolderOf(stored),
    accepts: (value) => typeof value === "string" && value.length <= 4096,
  },
  stickerFavorites: {
    plugin: "stickers",
    writable: true,
    decode: stringList,
    accepts: (value) =>
      Array.isArray(value) &&
      value.length <= 10000 &&
      value.every((item) => typeof item === "string" && item.length <= 4096),
  },
  // Template backends retain these legacy keys while the plugin owns editing.
  templateFolder: {
    plugin: "page-templates",
    writable: true,
    decode: storedString,
    accepts: (value) => typeof value === "string" && value.length <= 4096,
  },
  templateGalleryUrl: {
    plugin: "page-templates",
    writable: true,
    decode: storedString,
    accepts: (value) => typeof value === "string" && value.length <= 4096,
  },
  // Read back through the store's parser: anything stored, or written, comes out well formed.
  calculator: {
    plugin: "calculator",
    writable: true,
    decode: (stored) => parseCalculatorData(stored),
    accepts: (value) => typeof value === "object" && value !== null && !Array.isArray(value),
  },
};

/** Where the settings are kept. */
export interface PreferencePorts {
  read(key: PreferenceKey): unknown;
  write<K extends PreferenceKey>(key: K, value: PreferenceMap[K]): Promise<void>;
}

/** The `preferences` capability provider, for the plugin host. */
export function preferenceProvider(
  ports: PreferencePorts,
): (session: PluginSession) => PreferenceService {
  return (session) => {
    const reservation = <K extends PreferenceKey>(key: K): Reservation<K> => {
      const reserved = Object.prototype.hasOwnProperty.call(RESERVED_PREFERENCES, key)
        ? (RESERVED_PREFERENCES[key] as Reservation<K>)
        : null;
      if (reserved?.plugin !== session.pluginId) {
        throw new PluginHostError(
          "PermissionDenied",
          session.pluginId,
          `The preference "${String(key)}" is not reserved for this plugin`,
        );
      }
      return reserved;
    };
    const service: PreferenceService = {
      setIfUnchanged: async (key, expected, value) => {
        const current = reservation(key).decode(ports.read(key));
        if (JSON.stringify(current) !== JSON.stringify(expected))
          throw new PluginHostError(
            "Conflict",
            session.pluginId,
            "Preferences changed while editing",
          );
        await service.set(key, value);
      },
      get: (key) => reservation(key).decode(ports.read(key)),
      set: async (key, value) => {
        const reserved = reservation(key);
        if (!reserved.writable) {
          throw new PluginHostError("ReadOnly", session.pluginId, `"${key}" is read only`);
        }
        if (!reserved.accepts(value)) {
          throw new PluginHostError("InvalidInput", session.pluginId, `Invalid value for "${key}"`);
        }
        if (session.resources.signal.aborted) {
          throw new PluginHostError("StaleContext", session.pluginId, "The plugin has stopped");
        }
        // A copy: later changes to the plugin's array must not leak into the settings.
        await ports.write(key, reserved.decode(value));
      },
    };
    return service;
  };
}
