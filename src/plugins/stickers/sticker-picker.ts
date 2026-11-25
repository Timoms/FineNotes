/**
 * The sticker picker: a colour row, then Favourites, the built-in stickers
 * and the user's collections, drawn into a host mount. Hold a sticker to
 * toggle it as a favourite; tap it to place it.
 */

import { PALETTE } from "../../constants";
import { STICKERS, STICKER_CATEGORIES, type Sticker, stickerSvg } from "../../model/stickers";
import type { LibraryImage, LibraryListing } from "../../sdk";

/** What the user picked: a built-in sticker in a colour, or a picture of theirs. */
export type StickerChoice =
  { kind: "builtin"; sticker: Sticker; color: string } | { kind: "file"; path: string };

/** The collection stickers saved from a selection go into. */
export const SAVED_STICKERS_COLLECTION = "My stickers";

/** How long a press must last to toggle a favourite, in milliseconds. */
export const FAVORITE_HOLD_MS = 550;

/** How far a pointer may move before a press stops counting as a hold, in pixels. */
const HOLD_SLOP = 8;

/** The colour the picker opens with, remembered for the session. */
let lastColor: string = PALETTE[3];

/** One collection of the user's: a named, sorted set of pictures. */
export interface StickerCollection {
  name: string;
  images: LibraryImage[];
}

/**
 * The user's collections: one per subfolder, then loose pictures as
 * "My stickers" (unless a subfolder has that name). Empty collections are
 * left out; pictures and collections are sorted by name.
 */
export function stickerCollections(listing: LibraryListing): StickerCollection[] {
  const sorted = (images: readonly LibraryImage[]): LibraryImage[] =>
    [...images].sort((a, b) => a.name.localeCompare(b.name));
  const collections: StickerCollection[] = listing.folders.map((folder) => ({
    name: folder.name,
    images: sorted(folder.images),
  }));
  const loose = sorted(listing.images);
  const savedFolderExists = collections.some(
    (collection) => collection.name === SAVED_STICKERS_COLLECTION,
  );
  if (loose.length > 0 && !savedFolderExists) {
    collections.push({ name: SAVED_STICKERS_COLLECTION, images: loose });
  }
  return collections
    .filter((collection) => collection.images.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A data URL showing `svg` in an `<img>`. */
export function svgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

interface PickerItem {
  id: string;
  label: string;
  src: string;
  choice: StickerChoice;
}

export class StickerPicker {
  private readonly cleanups: Array<() => void> = [];
  private color = lastColor;

  constructor(
    private readonly contentEl: HTMLElement,
    private readonly library: () => LibraryListing,
    private readonly pick: (choice: StickerChoice) => void,
    private readonly favorites: string[],
    private readonly saveFavorites: (ids: string[]) => void,
  ) {
    this.render();
  }

  destroy(): void {
    this.cleanups.splice(0).forEach((cleanup) => cleanup());
    this.contentEl.empty();
  }

  private render(): void {
    const body = this.contentEl;
    const scrollTop = body.querySelector(".finenotes-x-sticker-scroll")?.scrollTop ?? 0;
    this.destroy();
    const listing = this.library();
    const collections = stickerCollections(listing);
    this.renderColors(body);
    const groups: Array<{ name: string; items: PickerItem[] }> = [
      ...STICKER_CATEGORIES.map((category) => ({
        name: category.label,
        items: STICKERS.filter((sticker) => sticker.category === category.id).map((sticker) => ({
          id: `builtin:${sticker.id}`,
          label: sticker.name,
          src: svgDataUrl(stickerSvg(sticker, this.color)),
          choice: { kind: "builtin", sticker, color: this.color } satisfies StickerChoice,
        })),
      })),
      ...collections.map((collection) => ({
        name: collection.name,
        items: collection.images.map((image) => ({
          id: `file:${image.path}`,
          label: image.name,
          src: image.preview,
          choice: { kind: "file", path: image.path } satisfies StickerChoice,
        })),
      })),
    ];
    const scroll = body.createDiv({ cls: "finenotes-x-sticker-scroll" });
    const all = groups.flatMap((group) => group.items);
    const favorites = this.favorites.flatMap((id) => all.filter((item) => item.id === id));
    for (const group of [{ name: "Favourites", items: favorites }, ...groups]) {
      if (!group.items.length) continue;
      const section = scroll.createDiv({ cls: "finenotes-x-sticker-group" });
      section.createEl("h3", { text: group.name });
      const grid = section.createDiv({ cls: "finenotes-x-sticker-grid" });
      for (const item of group.items) {
        this.cell(grid, item.id, item.label, item.src, () => this.pick(item.choice));
      }
    }
    scroll.scrollTop = scrollTop;
    body.createDiv({
      cls: "finenotes-x-sticker-hint",
      text: collections.length
        ? `Your own stickers live in “${listing.folder}”: one folder per collection.`
        : `Lasso anything and choose “Save as sticker” to start your own collection in “${listing.folder}”.`,
    });
  }

  private renderColors(body: HTMLElement): void {
    const row = body.createDiv({ cls: "finenotes-x-sticker-colors" });
    for (const color of PALETTE) {
      if (color === "#ffffff") continue;
      const swatch = row.createEl("button", {
        cls: "finenotes-x-sticker-swatch clickable-icon",
        attr: { "aria-label": `Colour ${color}`, "aria-pressed": String(color === this.color) },
      });
      swatch
        .createSpan({ cls: "finenotes-x-sticker-swatch-disc" })
        .setCssStyles({ backgroundColor: color });
      swatch.toggleClass("is-active", color === this.color);
      swatch.addEventListener("click", () => {
        this.color = color;
        lastColor = color;
        this.render();
      });
    }
  }

  private cell(
    grid: HTMLElement,
    id: string,
    label: string,
    src: string,
    onPick: () => void,
  ): void {
    const favorite = this.favorites.includes(id);
    const button = grid.createEl("button", {
      cls: "finenotes-x-sticker-cell clickable-icon",
      attr: {
        "aria-label": `${label}${favorite ? ", favourite" : ""}`,
        title: `${label} — hold to toggle favourite`,
      },
    });
    button.toggleClass("is-favorite", favorite);
    button.createEl("img", { attr: { src, alt: "", draggable: "false" } });
    let timer: number | undefined;
    let held = false;
    let refresh: number | undefined;
    this.cleanups.push(() => window.clearTimeout(refresh));
    let origin: { x: number; y: number } | undefined;
    const cancel = (): void => {
      window.clearTimeout(timer);
      timer = undefined;
    };
    this.cleanups.push(cancel);
    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType === "pen" || event.pointerType === "mouse")
        button.addClass("is-previewing");
    });
    button.addEventListener("pointerleave", () => {
      cancel();
      button.removeClass("is-previewing");
    });
    button.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      cancel();
      held = false;
      origin = { x: event.clientX, y: event.clientY };
      timer = window.setTimeout(() => {
        held = true;
        const index = this.favorites.indexOf(id);
        if (index < 0) this.favorites.push(id);
        else this.favorites.splice(index, 1);
        this.saveFavorites([...this.favorites]);
        // Keep the pressed element until release, so a hold cannot insert.
        button.toggleClass("is-favorite", index < 0);
      }, FAVORITE_HOLD_MS);
    });
    button.addEventListener("pointermove", (event) => {
      if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > HOLD_SLOP)
        cancel();
    });
    button.addEventListener("pointerup", () => {
      cancel();
      if (held) refresh = window.setTimeout(() => this.render(), 0);
    });
    button.addEventListener("pointercancel", cancel);
    button.addEventListener("contextmenu", (event) => event.preventDefault());
    button.addEventListener("click", (event) => {
      if (held) {
        event.preventDefault();
        return;
      }
      onPick();
    });
  }
}
