/**
 * The `content` capability: host-kept picture libraries, placing pictures on
 * the page and the lasso's "Save as" offer.
 *
 * The backends stay in the host: the vault listing, attachment saving,
 * placement, undo, protection and stale-view checks. This module checks what
 * a plugin asks for before it reaches them, and keeps the selection offers
 * the notebook views read.
 *
 * Pure: no DOM, no Obsidian.
 */

import { isImagePath } from "../canvas/image-raster";
import { stickerFolderOf } from "../model/stickers";
import { PluginHostError } from "../sdk/errors";
import type {
  ContentLibrary,
  ContentPlacement,
  ContentService,
  ContentSource,
  LibraryFolder,
  LibraryImage,
  LibraryListing,
  SelectionSaveOffer,
} from "../sdk/content";
import type { Disposable, PluginId, Point, ViewContext, ViewHandle } from "../sdk/types";
import type { PluginSession } from "./host";

/** Which built-in plugin may use each library. */
export const RESERVED_CONTENT_LIBRARIES: Readonly<Record<ContentLibrary, PluginId>> = {
  stickers: "stickers",
};

/** The vault folder of `library`, from the settings it is kept in. */
export function libraryFolderOf(
  library: ContentLibrary,
  settings: { stickerFolder?: unknown },
): string {
  switch (library) {
    case "stickers":
      return stickerFolderOf(settings.stickerFolder);
  }
}

/** A checked placement, as the host's insertion takes it. */
export interface HostPlacement {
  readonly at: Point | null;
  readonly sticky: { readonly color: string; readonly type: "note" | "index-tab" } | null;
}

/** Where the libraries are read and pictures placed. */
export interface ContentPorts {
  openScanner?(view: ViewHandle, current: () => boolean, closed: () => void): Disposable;
  /** Whether `view` shows a notebook pictures can be placed in. */
  ready(view: ViewHandle): boolean;
  /** The library's vault folder. */
  folder(library: ContentLibrary): string;
  /** The pictures and direct subfolders of `folder`; null when there is no such folder. */
  list(folder: string): { images: LibraryImage[]; folders: LibraryFolder[] } | null;
  insertSvg(
    view: ViewHandle,
    svg: string,
    name: string,
    placement: HostPlacement,
  ): Promise<boolean>;
  /**
   * Place a vault picture. `current` turns false once the plugin's view has
   * moved on; check it again after reading the file.
   */
  insertFile(
    view: ViewHandle,
    path: string,
    placement: HostPlacement,
    current: () => boolean,
  ): Promise<boolean>;
  selection: SelectionSaveRegistry;
}

/** An active "Save as" offer, as the notebook views see it. */
export interface ActiveSelectionSave {
  readonly pluginId: PluginId;
  readonly library: ContentLibrary;
  readonly collection: string;
}

/** The lasso "Save as" offers plugins make, one per library. */
export class SelectionSaveRegistry {
  private readonly offers = new Map<ContentLibrary, ActiveSelectionSave>();

  /** The offer for `library`, if a plugin makes one. */
  get(library: ContentLibrary): ActiveSelectionSave | null {
    return this.offers.get(library) ?? null;
  }

  has(library: ContentLibrary): boolean {
    return this.offers.has(library);
  }

  /** Add an offer; the returned function withdraws it. */
  add(offer: ActiveSelectionSave): () => void {
    this.offers.set(offer.library, offer);
    return () => {
      if (this.offers.get(offer.library) === offer) this.offers.delete(offer.library);
    };
  }
}

/** The largest SVG a plugin may place, in characters. */
export const MAX_SVG_LENGTH = 512 * 1024;
const MAX_NAME_LENGTH = 200;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** A standalone SVG document without script, event handlers or embedded HTML. */
export function isSafeSvg(svg: unknown): svg is string {
  return (
    typeof svg === "string" &&
    svg.length <= MAX_SVG_LENGTH &&
    /^\s*<svg[\s>]/.test(svg) &&
    !/<\s*(script|foreignObject|iframe)\b/i.test(svg) &&
    !/\son[a-z]+\s*=/i.test(svg) &&
    !/javascript:/i.test(svg)
  );
}

/** A single folder or file name: no slashes, not "." or "..". */
function isPlainName(name: unknown, max: number): name is string {
  return (
    typeof name === "string" &&
    name.trim() !== "" &&
    name.length <= max &&
    !/[/\\]/.test(name) &&
    name !== "." &&
    name !== ".."
  );
}

/** The `content` capability provider, for the plugin host. */
export function contentProvider(ports: ContentPorts): (session: PluginSession) => ContentService {
  return (session) => {
    const invalid = (message: string): never => {
      throw new PluginHostError("InvalidInput", session.pluginId, message);
    };
    const reserved = (library: ContentLibrary): void => {
      if (!Object.prototype.hasOwnProperty.call(RESERVED_CONTENT_LIBRARIES, library))
        invalid(`Unknown library "${String(library)}"`);
      if (RESERVED_CONTENT_LIBRARIES[library] !== session.pluginId) {
        throw new PluginHostError(
          "PermissionDenied",
          session.pluginId,
          `The "${library}" library is not reserved for this plugin`,
        );
      }
    };
    const placementOf = (placement: ContentPlacement | undefined): HostPlacement => {
      const at = placement?.at ?? null;
      if (at !== null && !(Number.isFinite(at.x) && Number.isFinite(at.y)))
        invalid("Invalid placement point");
      const sticky = placement?.sticky ?? null;
      if (
        sticky !== null &&
        (typeof sticky.color !== "string" ||
          !HEX_COLOR.test(sticky.color) ||
          (sticky.type !== undefined && sticky.type !== "note" && sticky.type !== "index-tab"))
      )
        invalid("Invalid sticky note");
      return {
        at: at && { x: at.x, y: at.y },
        sticky: sticky && { color: sticky.color, type: sticky.type ?? "note" },
      };
    };
    const libraryPath = (library: ContentLibrary, path: string): string => {
      reserved(library);
      const folder = ports.folder(library);
      if (
        typeof path !== "string" ||
        !path.startsWith(`${folder}/`) ||
        path.split("/").some((part) => part === "" || part === "." || part === "..") ||
        !isImagePath(path)
      )
        invalid("Not a picture of this library");
      return path;
    };
    const editable = (view: ViewContext): void => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      if (!ports.ready(view.id))
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "No editable notebook in this view",
        );
    };
    return {
      openScanner: (view) => {
        editable(view);
        if (!ports.openScanner)
          throw new PluginHostError("Unsupported", session.pluginId, "Scanning is unavailable");
        let owned: Disposable | null = null;
        let closed = false;
        const dialog = ports.openScanner(
          view.id,
          () => session.isCurrent(view),
          () => {
            closed = true;
            owned?.dispose();
          },
        );
        if (closed) {
          dialog.dispose();
          return { dispose() {} };
        }
        owned = view.resources.add(dialog);
        return owned;
      },
      library: (library) => {
        reserved(library);
        const folder = ports.folder(library);
        return copyListing(folder, ports.list(folder));
      },
      insertImage: async (view, source: ContentSource, placement) => {
        editable(view);
        const where = placementOf(placement);
        if (source?.kind === "svg") {
          if (!isSafeSvg(source.svg)) invalid("Invalid SVG picture");
          if (!isPlainName(source.name, MAX_NAME_LENGTH)) invalid("Invalid picture name");
          return ports.insertSvg(view.id, source.svg, source.name, where);
        }
        if (source?.kind === "library") {
          const path = libraryPath(source.library, source.path);
          return ports.insertFile(view.id, path, where, () => session.isCurrent(view));
        }
        return invalid("Invalid picture source");
      },
      offerSelectionSave: (offer: SelectionSaveOffer) => {
        reserved(offer.library);
        if (!isPlainName(offer.collection, 255) || offer.collection.startsWith("."))
          invalid("Invalid collection name");
        const taken = (): void => {
          if (ports.selection.has(offer.library)) {
            throw new PluginHostError(
              "DuplicateContribution",
              session.pluginId,
              `The "${offer.library}" library already offers saving selections`,
            );
          }
        };
        taken();
        const active: ActiveSelectionSave = {
          pluginId: session.pluginId,
          library: offer.library,
          collection: offer.collection,
        };
        return session.contribute(() => {
          taken();
          return { dispose: ports.selection.add(active) };
        });
      },
    };
  };
}

function copyListing(
  folder: string,
  listing: { images: LibraryImage[]; folders: LibraryFolder[] } | null,
): LibraryListing {
  const images = (list: readonly LibraryImage[]): LibraryImage[] =>
    list.map((image) => ({ path: image.path, name: image.name, preview: image.preview }));
  return {
    folder,
    images: images(listing?.images ?? []),
    folders: (listing?.folders ?? []).map((child) => ({
      name: child.name,
      path: child.path,
      images: images(child.images),
    })),
  };
}
