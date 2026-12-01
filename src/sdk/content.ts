import type { CalculatorPreference } from "./calculator";
import type { Disposable, Point, ViewContext, EraserMode, EraserFilter } from "./types";
import type { SelectionMode, TextStyle, RulerSettings, PenPreset } from "./types";

// ---------------------------------------------------------------- content

/**
 * A host-kept picture library: a vault folder chosen in FineNotes' settings.
 * Each library is reserved for one built-in plugin.
 */
export type ContentLibrary = "stickers";

/** A picture file in a library. */
export interface LibraryImage {
  /** Vault path; pass it back to {@link ContentService.insertImage}. */
  readonly path: string;
  /** The file name without its extension. */
  readonly name: string;
  /** A URL an `<img>` can show. */
  readonly preview: string;
}

/** A subfolder of a library, with the pictures directly in it. */
export interface LibraryFolder {
  readonly name: string;
  readonly path: string;
  readonly images: readonly LibraryImage[];
}

/**
 * What a library holds, unsorted. Only pictures FineNotes can place are
 * listed; subfolders are listed even when they hold none.
 */
export interface LibraryListing {
  /** The library's vault folder, as the settings name it. */
  readonly folder: string;
  /** Pictures directly in the folder. */
  readonly images: readonly LibraryImage[];
  /** Direct subfolders. */
  readonly folders: readonly LibraryFolder[];
}

/** A picture to place: SVG text the plugin made, or a file of a library. */
export type ContentSource =
  | {
      kind: "svg";
      /** A standalone `<svg>` document: no scripts, event handlers or foreign objects. */
      svg: string;
      /** Suggested attachment name, without extension. */
      name: string;
    }
  | { kind: "library"; library: ContentLibrary; path: string };

/** Where and how to place a picture. */
export interface ContentPlacement {
  /** Centre it on this screen point. Default: the visible part of the current page. */
  at?: Point | null;
  /**
   * Make it a sticky note: paper that holds its own handwriting. The colour
   * is stored with the note; `#rrggbb`.
   */
  sticky?: { color: string; type?: "note" | "index-tab" };
}

/**
 * Offer "Save as …" for lasso selections. The host renders the selection,
 * files it in the library's `collection` subfolder and tells the user where.
 */
export interface SelectionSaveOffer {
  library: ContentLibrary;
  /** One folder name, no slashes. */
  collection: string;
}

/**
 * The `content` capability: host-kept picture libraries and placing pictures
 * on the page. The host saves attachments, places, selects and makes the
 * insertion undoable; it refuses protected notebooks and stale views.
 */
export interface ContentService {
  /** Open the calibrated host scanner, owned by this document/plugin lifetime. */
  openScanner(view: ViewContext): Disposable;
  /** A library reserved for this plugin; `PermissionDenied` otherwise. */
  library(library: ContentLibrary): LibraryListing;
  /**
   * Place a picture on the current page of `view`. Resolves `true` once it is
   * placed, `false` when nothing was placed (a protected notebook, a view that
   * changed while a file was read, or bytes that are no picture — the host
   * says why). Rejects with `InvalidInput`, `StaleContext` or `Unsupported`.
   */
  insertImage(
    view: ViewContext,
    source: ContentSource,
    placement?: ContentPlacement,
  ): Promise<boolean>;
  /** Show the lasso's "Save as" action while the returned handle lives. */
  offerSelectionSave(offer: SelectionSaveOffer): Disposable;
}

// ------------------------------------------------------------ preferences

/**
 * FineNotes settings a built-in plugin may use. Legacy keys remain in the settings file
 * while plugin-owned providers edit them through reserved access. The host
 * reserves each key for one plugin and validates writes.
 */
export interface PreferenceMap {
  /** The stickers library folder, editable by its plugin settings provider. */
  stickerFolder: string;
  /** Favourite sticker ids, in order: `builtin:<id>` or `file:<vault path>`. */
  stickerFavorites: readonly string[];
  /** The vault folder of My templates and saved notebook templates. */
  templateFolder: string;
  /** The template gallery index's address; empty is FineNotes' own gallery. */
  templateGalleryUrl: string;
  /** The calculator's switches, every notebook's history and its windows' places. */
  calculator: CalculatorPreference;
  calculatorInkHeight: number;
  imagesFolder: string;
  exportsFolder: string;
  eraserMode: EraserMode;
  eraserSize: number;
  eraserFilter: EraserFilter;
  lassoMode: SelectionMode;
  textStyle: TextStyle;
  textToolPinned: boolean;
  textDragSize: boolean;
  shapeStyle: {
    fill?: "soft" | "solid";
    dash?: "dash" | "dot";
    round?: boolean;
    heads?: { start?: "open" | "filled"; end?: "open" | "filled" };
  };
  penAutoShape: boolean;
  ruler: RulerSettings;
  drawAndHold: boolean;
  pressureWidth: boolean;
  handwritingCleanup: boolean;
  penCursor: "ink" | "crosshair" | "arrow";
  barrelButton: "erase" | "lasso" | "pan" | "none";
  highlighterAlpha: number;
  straightHighlighter: boolean;
  savedPens: readonly PenPreset[];
  lastPen: PenPreset | null;
  recentColors: readonly string[];
  customColors: readonly string[];
  lassoFilter: Record<
    "handwriting" | "images" | "shapes" | "arrows" | "textBoxes" | "tables" | "graphs",
    boolean
  >;
}

export type PreferenceKey = keyof PreferenceMap;

/** The `preferences` capability: reserved FineNotes settings. */
export interface PreferenceService {
  /** Rejects Conflict if the current decoded value differs from expected. */
  setIfUnchanged<K extends PreferenceKey>(
    key: K,
    expected: PreferenceMap[K],
    value: PreferenceMap[K],
  ): Promise<void>;
  /** The current value, a copy. `PermissionDenied` for a key not reserved for this plugin. */
  get<K extends PreferenceKey>(key: K): PreferenceMap[K];
  /**
   * Save a new value. Rejects with `PermissionDenied` (not reserved),
   * `ReadOnly` (the plugin may only read it) or `InvalidInput`.
   */
  set<K extends PreferenceKey>(key: K, value: PreferenceMap[K]): Promise<void>;
}
