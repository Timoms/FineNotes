import type { InsertPosition, PreviewChoice } from "./pickers";
import type { PageHandle, ViewContext } from "./types";

// ------------------------------------------------------------- templates

/**
 * Paper and line colours and spacing on top of a built-in template. Colours
 * are `#rrggbb`; `spacing` is one of the catalogue's spacing steps. An absent
 * entry keeps the template's own.
 */
export interface TemplatePaperStyle {
  paper?: string;
  rule?: string;
  spacing?: number;
}

/**
 * A built-in paper as plain data. The host turns it into the page's backdrop;
 * a plugin never builds notebook backdrops itself.
 */
export interface TemplatePaper {
  /** A built-in template id, as the host's template browser reports it. */
  ruling: string;
  /** A paper colour id of {@link TemplateCatalogue.paperColors}. */
  color: string;
  style: TemplatePaperStyle;
}

/** A page size: a size id of the host's size list, or `"keep"` for the page's current size. */
export interface TemplateSize {
  sizeId: string;
  /** Ignored for `"keep"`, which keeps the orientation too. */
  landscape: boolean;
}

/** The host's paper style choices, for a picker to offer. */
export interface TemplateCatalogue {
  /** `paper` is the fill each paper colour gives, `#rrggbb`. */
  paperColors: readonly { id: string; label: string; paper: string }[];
  paperSwatches: readonly { label: string; color: string }[];
  /** `color: null` is "the template's own line colour". */
  ruleSwatches: readonly { label: string; color: string | null }[];
  spacingSteps: readonly { label: string; k: number }[];
}

/** Where a picker starts: the reference page's paper, size and whether "Current size" is offered. */
export interface TemplateStart {
  paper: TemplatePaper;
  size: TemplateSize;
  keepSize: boolean;
}

/** Add a page next to the reference page, or change the reference page's template. */
export type TemplateTarget = { mode: "add"; position: InsertPosition } | { mode: "change" };

/**
 * A paper from the user's template library ("My templates"), as the host's
 * template browser offered it. Opaque: only papers the host handed out are
 * accepted back.
 */
export interface LibraryPaper {
  readonly id: string;
  readonly name: string;
  /** The vault path of the template file it is a page of. */
  readonly file: string;
}

export type TemplateSelection =
  { kind: "built-in"; ruling: string } | { kind: "library"; paper: LibraryPaper };

/** What a template picker applies. */
export type TemplateChoice =
  | { kind: "paper"; paper: TemplatePaper; size: TemplateSize }
  | { kind: "library"; paper: LibraryPaper };

export interface PaperControlsOptions {
  size: TemplateSize;
  color: string;
  /** Offer "Current size". */
  keepSize: boolean;
  onChange: (state: { size: TemplateSize; color: string }) => void;
}

export interface TemplateBrowserOptions {
  /** The built-in template selected first. */
  selected: string;
  onSelect: (selection: TemplateSelection) => void;
  /** A double tap: choose it and be done. */
  onActivate: (selection: TemplateSelection) => void;
  /** Template file `file` was deleted from My templates, every page of it. */
  onRemoved: (file: string) => void;
}

/**
 * The host's template browser: My templates and every built-in template in
 * sections, each previewed with the real paper painter. Lives until disposed,
 * the view goes away or the plugin stops.
 */
export interface TemplateBrowser {
  /** Paint every built-in preview as `paper` at `size`. */
  repaint(paper: { color: string; style: TemplatePaperStyle }, size: TemplateSize): void;
  /** Show `selection` as chosen. */
  show(selection: TemplateSelection): void;
  /** Scroll the chosen card into view, scrolling only the browser. */
  reveal(): void;
  dispose(): void;
}

/** The reference page's paper and the recently used ones, as they were when listed. */
export interface RecentTemplates {
  readonly choices: readonly PreviewChoice[];
  /** Add a page with one of {@link choices}. One undo step. */
  add(id: string, position: InsertPosition): void;
}

/** A cover page's design × colour picker. */
export interface CoverChoices {
  read(): {
    choices: readonly PreviewChoice[];
    selected: string;
    color: string;
    colors: readonly { label: string; color: string }[];
  };
  /** One undoable change of the cover's design and colour. */
  change(id: string, color: string): void;
}

/**
 * The `templates` capability: the host's paper catalogue, renderer-backed
 * previews, the vault template library and gallery, and undoable page
 * template edits. The picker UI and its flow belong to the plugin.
 */
export interface TemplateService {
  catalogue(): TemplateCatalogue;
  /** The reference page's paper and the recently used ones, previewed at its size. */
  recent(view: ViewContext, page: PageHandle): RecentTemplates;
  /**
   * Where a picker for `page` starts, or null when the page cannot take it
   * (the host has told the user why).
   */
  start(view: ViewContext, page: PageHandle, target: TemplateTarget): TemplateStart | null;
  /** Draw the host's page size, paper colour and orientation controls into `element`. */
  paperControls(view: ViewContext, element: HTMLElement, options: PaperControlsOptions): void;
  /** Draw the host's template browser for `page` into `element`. */
  browser(
    view: ViewContext,
    page: PageHandle,
    element: HTMLElement,
    options: TemplateBrowserOptions,
  ): TemplateBrowser;
  /** Apply a choice: one undoable page addition or template change. */
  apply(
    view: ViewContext,
    page: PageHandle,
    target: TemplateTarget,
    choice: TemplateChoice,
  ): Promise<void>;
  /** The design × colour picker of cover page `page`. */
  cover(view: ViewContext, page: PageHandle): CoverChoices;
  /** Save page `page`, as it looks, to My templates. */
  savePage(view: ViewContext, page: PageHandle): Promise<void>;
  /** Save the whole notebook as a template package. */
  saveNotebook(view: ViewContext): Promise<void>;
  /** Browse the community template gallery. */
  openGallery(): Promise<void>;
  /** Share a template from My templates with the community gallery. */
  share(): Promise<void>;
  /** Pick a template package in the vault and create a notebook from it. */
  newNotebookFromTemplate(): void;
}
