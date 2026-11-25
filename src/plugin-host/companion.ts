/**
 * Companion palettes: the radial pen menu's sticker and sticky-note palettes,
 * filled by built-in plugins through `ui.companionPalette`.
 *
 * The pen menu (src/view/floating-pen-menu.ts) draws the palettes; it asks
 * this registry for the choices of a slot and hands a choice back.
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "../sdk/errors";
import type {
  CompanionPaletteContribution,
  CompanionPaletteItem,
  CompanionPaletteSlot,
  Disposable,
  PluginId,
  Point,
  ViewHandle,
} from "../sdk/types";
import { isSafeSvg } from "./content";
import type { PluginSession } from "./host";

/** Which built-in plugin may fill each slot. */
export const RESERVED_COMPANION_PALETTES: Readonly<Record<CompanionPaletteSlot, PluginId>> = {
  stickers: "stickers",
  sticky: "stickers",
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const MAX_ITEMS = 200;

interface Entry {
  readonly session: PluginSession;
  readonly palette: CompanionPaletteContribution;
}

/** The filled slots, as the pen menu sees them. */
export class CompanionPaletteRegistry {
  private readonly entries = new Map<CompanionPaletteSlot, Entry>();
  private readonly listeners = new Set<() => void>();

  has(slot: CompanionPaletteSlot): boolean {
    return this.entries.has(slot);
  }

  /**
   * The slot's choices for `view`; empty when no plugin fills it, the plugin
   * stopped or its choices are invalid (which stops the plugin).
   */
  items(
    slot: CompanionPaletteSlot,
    view: ViewHandle,
    ink: { color: string },
  ): CompanionPaletteItem[] {
    const entry = this.entries.get(slot);
    const context = entry?.session.viewContext(view);
    if (!entry || !context) return [];
    const read = entry.session.guard(() =>
      checkItems(entry.session.pluginId, slot, entry.palette.items(context, { ...ink })),
    );
    return read() ?? [];
  }

  /** Hand the choice `id` to the plugin that fills `slot`. */
  choose(
    slot: CompanionPaletteSlot,
    view: ViewHandle,
    id: string,
    at: Point | null,
    ink: { color: string },
  ): void {
    const entry = this.entries.get(slot);
    const context = entry?.session.viewContext(view);
    if (!entry || !context) return;
    const choose = entry.session.guard(() =>
      entry.palette.choose(context, id, at && { x: at.x, y: at.y }, { ...ink }),
    );
    void choose();
  }

  /** Call `listener` after every change. Returns what stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Register `palette` for `session`'s plugin; see `UiService.companionPalette`. */
  register(session: PluginSession, palette: CompanionPaletteContribution): Disposable {
    const slot = palette?.slot;
    if (!Object.prototype.hasOwnProperty.call(RESERVED_COMPANION_PALETTES, slot)) {
      throw new PluginHostError("InvalidInput", session.pluginId, "Unknown companion palette");
    }
    if (RESERVED_COMPANION_PALETTES[slot] !== session.pluginId) {
      throw new PluginHostError(
        "PermissionDenied",
        session.pluginId,
        `The "${slot}" companion palette is not reserved for this plugin`,
      );
    }
    if (typeof palette.items !== "function" || typeof palette.choose !== "function") {
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid companion palette");
    }
    const taken = (): void => {
      if (this.entries.has(slot)) {
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          `The "${slot}" companion palette is already filled`,
        );
      }
    };
    taken();
    const entry: Entry = { session, palette: { ...palette } };
    return session.contribute(() => {
      taken();
      this.entries.set(slot, entry);
      this.changed();
      return {
        dispose: () => {
          if (this.entries.get(slot) !== entry) return;
          this.entries.delete(slot);
          this.changed();
        },
      };
    });
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Copies of valid choices; throws `InvalidInput` for anything else. */
function checkItems(
  pluginId: PluginId,
  slot: CompanionPaletteSlot,
  items: readonly CompanionPaletteItem[],
): CompanionPaletteItem[] {
  const invalid = (message: string): never => {
    throw new PluginHostError("InvalidInput", pluginId, message);
  };
  if (!Array.isArray(items) || items.length > MAX_ITEMS) invalid("Invalid palette choices");
  const ids = new Set<string>();
  return items.map((item) => {
    if (typeof item?.id !== "string" || !item.id || ids.has(item.id))
      invalid("Palette choices need unique ids");
    if (typeof item.label !== "string" || !item.label.trim())
      invalid(`Palette choice "${item.id}" has no label`);
    if (!isSafeSvg(item.svg)) invalid(`Palette choice "${item.id}" has an invalid SVG`);
    if (
      (slot === "sticky" || item.color !== undefined) &&
      (typeof item.color !== "string" || !HEX_COLOR.test(item.color))
    )
      invalid(`Palette choice "${item.id}" has an invalid colour`);
    ids.add(item.id);
    return {
      id: item.id,
      label: item.label,
      svg: item.svg,
      ...(item.color !== undefined ? { color: item.color } : {}),
    };
  });
}
