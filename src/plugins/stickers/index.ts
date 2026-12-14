/**
 * Stickers: the sticker and sticky-note pickers of the toolbar, the radial
 * pen menu's sticker and sticky-note palettes, and the lasso's "Save as
 * sticker".
 *
 * Built on the public SDK only. The host keeps the sticker library folder
 * (Settings → Stickers), saving attachments, placing pictures and undo.
 */

import { STICKERS, stickerFileName, stickerSvg } from "../../sdk";
import type {
  ContentPlacement,
  ContentService,
  ContentSource,
  HostMount,
  PluginDefinition,
  PreferenceService,
  UiService,
  ViewContext,
} from "../../sdk";
import { SAVED_STICKERS_COLLECTION, type StickerChoice, StickerPicker } from "./sticker-picker";
import { StickyNotePicker } from "./sticky-note-picker";
import { STICKY_NOTE_COLORS, stickyNoteFileName, stickyNoteSvg } from "./sticky-note-paper";

export const STICKERS_PLUGIN_ID = "stickers";

/** How many built-in stickers the radial pen menu offers. */
const QUICK_STICKER_COUNT = 24;

/** The CSS scope the picker styles live under. */
const PICKER_CLASS = "finenotes-x-plugin-picker";

export function stickersPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Sticker preferences are unavailable");
        return [
          {
            kind: "text",
            id: "folder",
            label: "Sticker collections folder",
            placeholder: "FineNotesX stickers",
            hint: "Where your own stickers live, one folder per collection. Stickers saved from a selection go into My stickers there.",
            read: () => preferences.get("stickerFolder"),
            change: (value) =>
              preferences.set(
                "stickerFolder",
                value
                  .trim()
                  .replace(/\\/g, "/")
                  .replace(/^\/+|\/+$/g, ""),
              ),
          },
        ];
      },
    },
    manifest: {
      id: STICKERS_PLUGIN_ID,
      name: "Stickers",
      category: "Content",
      icon: "smile",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui", "content", "preferences"],
    },
    create: () => ({
      activate: (context) => {
        const ui = context.service("ui");
        const content = context.service("content");
        const preferences = context.service("preferences");
        const place = placer(ui, content);

        ui.toolbar({
          id: "stickers/stickers",
          legacyToolbarId: "stickers",
          label: "Stickers",
          icon: "sticker",
          hideInPractice: true,
          showCaret: false,
          action: {
            menu: (view) => [
              {
                kind: "mount",
                id: "stickers",
                label: "Stickers",
                render: (mount) => renderStickerPicker(mount, view, content, preferences, place),
              },
            ],
          },
        });

        ui.toolbar({
          id: "stickers/sticky-notes",
          legacyToolbarId: "sticky-notes",
          label: "Sticky Notes",
          icon: "sticky-note",
          hideInPractice: true,
          showCaret: false,
          action: {
            menu: (view) => [
              {
                kind: "mount",
                id: "sticky-notes",
                label: "Sticky Notes",
                render: (mount) => renderStickyNotePicker(mount, view, place),
              },
            ],
          },
        });

        ui.companionPalette({
          slot: "stickers",
          items: (_view, ink) =>
            STICKERS.slice(0, QUICK_STICKER_COUNT).map((sticker) => ({
              id: sticker.id,
              label: sticker.name,
              svg: stickerSvg(sticker, ink.color),
            })),
          choose: (view, id, _at, ink) => {
            const sticker = STICKERS.find((item) => item.id === id);
            return sticker && place.sticker(view, { kind: "builtin", sticker, color: ink.color });
          },
        });

        ui.companionPalette({
          slot: "sticky",
          items: () =>
            STICKY_NOTE_COLORS.map((color) => ({
              id: color,
              label: "Peel off sticky note",
              svg: stickyNoteSvg(color),
              color,
            })),
          choose: (view, id, at) => {
            const color = STICKY_NOTE_COLORS.find((item) => item === id);
            return color && place.stickyNote(view, color, "note", 1, at);
          },
        });

        content.offerSelectionSave({ library: "stickers", collection: SAVED_STICKERS_COLLECTION });
      },
    }),
  };
}

/** Placing stickers and sticky notes, with the notices a failure gets. */
function placer(ui: UiService, content: ContentService) {
  const insert = async (
    view: ViewContext,
    source: ContentSource,
    placement: ContentPlacement,
    what: "sticker" | "sticky note",
  ): Promise<void> => {
    try {
      await content.insertImage(view, source, placement);
    } catch (error) {
      console.error(`FolioWorks: ${what} insertion failed`, error);
      ui.notice(`Couldn't insert that ${what}.`);
    }
  };
  return {
    sticker: (view: ViewContext, choice: StickerChoice): Promise<void> =>
      insert(
        view,
        choice.kind === "builtin"
          ? {
              kind: "svg",
              svg: stickerSvg(choice.sticker, choice.color),
              name: stickerFileName(choice.sticker, choice.color),
            }
          : { kind: "library", library: "stickers", path: choice.path },
        {},
        "sticker",
      ),
    stickyNote: (
      view: ViewContext,
      color: string,
      type: "note" | "index-tab",
      opacity: number,
      at: { x: number; y: number } | null = null,
    ): Promise<void> =>
      insert(
        view,
        {
          kind: "svg",
          svg: stickyNoteSvg(color, type, opacity),
          name: stickyNoteFileName(color, type),
        },
        { at, sticky: { color, type } },
        "sticky note",
      ),
  };
}

type Placer = ReturnType<typeof placer>;

function renderStickerPicker(
  mount: HostMount,
  view: ViewContext,
  content: ContentService,
  preferences: PreferenceService,
  place: Placer,
): void {
  mount.element.addClass(PICKER_CLASS);
  const picker = new StickerPicker(
    mount.element.createDiv(),
    () => content.library("stickers"),
    mount.guard((choice: StickerChoice) => {
      mount.close();
      return place.sticker(view, choice);
    }),
    [...preferences.get("stickerFavorites")],
    mount.guard((ids: string[]) => preferences.set("stickerFavorites", ids)),
  );
  mount.onClose(() => picker.destroy());
}

function renderStickyNotePicker(mount: HostMount, view: ViewContext, place: Placer): void {
  mount.element.addClass(PICKER_CLASS);
  const picker = new StickyNotePicker(
    mount.element.createDiv(),
    mount.guard((type, color, opacity) => {
      mount.close();
      return place.stickyNote(view, color, type, opacity);
    }),
  );
  mount.onClose(() => picker.destroy());
}
