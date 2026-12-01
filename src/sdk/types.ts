/**
 * Public contracts of the FineNotes plugin SDK.
 *
 * Plugins import from `src/sdk` only — never from the view, toolbar, renderer
 * or Obsidian. A service is added here together with its first real consumer;
 * see docs/architecture/PLUGIN_SDK_SPEC.md for the planned catalogue.
 *
 * Pure types, no Obsidian. DOM types appear only in {@link HostMount}, the
 * element a host panel lends to plugin-drawn content.
 */

import type { EditingActionsContribution } from "./editors";
import type { SearchService } from "./search";
import type { HandwritingService } from "./handwriting";
import type { CloudAiService } from "./cloud-ai";
import type { AudioService } from "./audio";
import type { NotebookImportService } from "./notebook-import";
import type { NotebookExportService } from "./notebook-export";
import type { SelectionPasteJob } from "./selection-placement";

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** A plugin id: lowercase words joined by hyphens, e.g. `watermark`. */
export type PluginId = string;
/** A contribution id, namespaced by its plugin: `watermark/settings`. */
export type ContributionId = string;
/** Host-minted handle of an open notebook. Not a vault path. */
export type DocumentHandle = string;
/** A page identity, valid only within the current document generation. */
export type PageHandle = string;
/** Text-box identity, valid only in its document generation. */
export type TextBoxHandle = string;
/** Host-minted handle of one notebook view (tab). */
export type ViewHandle = string;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Something that releases what it holds. Calling `dispose` twice is harmless. */
export interface Disposable {
  dispose(): void;
}

/**
 * Resources owned by one lifetime (a plugin activation, or one view binding).
 * When the lifetime ends, `signal` aborts and every added resource is disposed,
 * newest first.
 */
export interface Resources {
  readonly signal: AbortSignal;
  /**
   * Hand `resource` to this lifetime. The returned handle disposes it early
   * and forgets it. Adding to an ended lifetime disposes the resource at once
   * and throws `StaleContext`.
   */
  add(resource: Disposable): Disposable;
}

export type ErrorCode =
  | "PermissionDenied"
  | "IncompatibleApi"
  | "DuplicateContribution"
  | "DependencyUnavailable"
  | "InvalidInput"
  | "ReadOnly"
  | "StaleContext"
  | "Conflict"
  | "StorageFailure"
  | "ProviderFailure"
  | "Cancelled"
  | "Unsupported";

export interface PluginDependency {
  id: PluginId;
  /** Accepted versions of the dependency, e.g. `^1.2.0`. */
  version: string;
  /** An optional dependency may be missing or disabled. */
  optional?: boolean;
}

/** Read before any plugin code runs. */
export interface PluginManifest {
  id: PluginId;
  name: string;
  /** Presentation supplied by the plugin, never derived from its id. */
  description?: string;
  /** Obsidian icon name. */
  icon?: string;
  author?: string;
  category?: string;
  /** The plugin's own version, `major.minor.patch`. */
  version: string;
  /** Accepted SDK versions, e.g. `^0.2.0`. */
  api: string;
  /** The services the plugin may ask for. */
  capabilities: readonly Capability[];
  dependencies?: readonly PluginDependency[];
}

/** One notebook view, as one plugin sees it while bound to it. */
export interface ViewContext {
  readonly id: ViewHandle;
  readonly document: DocumentHandle;
  /** Advances when the view reloads or switches its notebook. */
  readonly documentEpoch: number;
  /** Released when the view closes, reloads, or the plugin stops. */
  readonly resources: Resources;
}

// ---------------------------------------------------------------- services

export interface CommandSpec {
  /** Namespaced id, `plugin-id/local-id`. */
  id: ContributionId;
  label: string;
  /** Whether the command is offered; omitted means always. */
  available?: (view: ViewContext | null) => boolean;
  run: (view: ViewContext | null) => void | Promise<void>;
  /**
   * The Obsidian command id a built-in feature shipped with, so existing
   * hotkeys keep working. Only ids the host has reserved are accepted.
   */
  legacyObsidianId?: string;
}

export interface CommandService {
  /** Throws `DuplicateContribution` for a taken id, `PermissionDenied` for an unreserved alias. */
  register(spec: CommandSpec): Disposable;
}

/**
 * A host-rendered control. Plugins describe controls; the host draws them
 * with FineNotes' own components, so every plugin looks and behaves alike.
 * `read` is called when the control is drawn; `change` and `run` errors stop
 * the plugin like any other callback error.
 */
export type Control =
  | {
      kind: "preview-choices";
      id: string;
      label: string;
      read: () => { choices: readonly PreviewChoice[]; selected?: string };
      change: (id: string) => void;
      closeOnChange?: boolean;
    }
  | {
      kind: "swatches";
      id: string;
      label: string;
      choices: readonly { label: string; color: string }[];
      read: () => string;
      change: (color: string) => void;
    }
  | {
      kind: "menu-list";
      id: string;
      label: string;
      groups: readonly {
        label?: string;
        badge?: string;
        folded?: boolean;
        description?: string;
        items: readonly MenuRow[];
      }[];
      run: (id: string) => void;
      toggle?: (id: string, on: boolean) => void | Promise<void>;
    }
  | {
      /**
       * Content the plugin draws itself into a host panel (a toolbar menu
       * or a dialog), for pickers no host control describes. The host still
       * owns anchoring, fitting, focus and dismissal.
       */
      kind: "mount";
      id: string;
      label?: string;
      render: (mount: HostMount) => void;
    }
  | {
      kind: "action";
      id: string;
      label: string;
      run: () => void | Promise<void>;
      /** An icon-only action, when supplied. */
      icon?: string;
      /** Close its toolbar menu after invoking it. */
      closeOnRun?: boolean;
      disabled?: () => boolean;
      /** A full-width toolbar menu row, optionally with a live label and availability. */
      presentation?: "link";
      state?: () => { label: string; disabled: boolean };
    }
  | {
      kind: "number";
      id: string;
      label: string;
      min: number;
      max: number;
      step: number;
      read: () => number;
      change: (value: number) => void | Promise<void>;
      presentation?: "compact" | "degree";
      disabled?: () => boolean;
      suffix?: string;
      ariaLabel?: string;
      hint?: string;
      commit?: "input" | "change";
    }
  | {
      kind: "toggle";
      id: string;
      label: string;
      read: () => boolean;
      change: (value: boolean) => void | Promise<void>;
      presentation?: "switch" | "icon";
      disabled?: () => boolean;
      icon?: string;
    }
  | {
      kind: "text" | "color";
      id: string;
      label: string;
      read: () => string;
      change: (value: string) => void | Promise<void>;
      hint?: string;
      placeholder?: string;
      commit?: "input" | "change";
    }
  | {
      kind: "choice-cards";
      id: string;
      label: string;
      choices: readonly {
        id: string;
        label: string;
        graphic: "ruler" | "triangle" | "protractor" | `selection-${SelectionMode}`;
      }[];
      /** Show text below each graphic in a grid of cards. */
      showLabels?: boolean;
      read: () => string;
      change: (value: string) => void | Promise<void>;
    }
  | {
      /** Quick numeric choices with an item-attached slider and live preview. */
      kind: "size-picker";
      id: string;
      label: string;
      presentation?: "quick" | "detail";
      /** Stroke-shaped choices and an editable millimetre field. */
      appearance?: "stroke";
      read: () => {
        value: number;
        quick: readonly number[];
        presets: readonly number[];
        stops: readonly number[];
        defaultValue: number;
        previewScale: number;
        stroke?: { style: PenKind; color: string; scale: number; floor: number };
      };
      format: (value: number) => string;
      change: (value: number) => void | Promise<void>;
    }
  | {
      /** A hue strip and recent/pinned swatches, drawn by the host. */
      kind: "color-strip";
      id: string;
      label: string;
      read: () => {
        color: string;
        themeColor: string;
        swatches: readonly { color: string; slot: number; locked: boolean }[];
        canPin: boolean;
      };
      change: (color: string) => void | Promise<void>;
      pin: (slot: number, color: string | null) => void | Promise<void>;
    }
  | {
      /** A menu of host-drawn pen illustrations and optional keyboard hints. */
      kind: "graphic-choices";
      id: string;
      label: string;
      emptyText?: string;
      read: () => {
        selected: string | readonly string[] | null;
        choices: readonly {
          id: string;
          label: string;
          style: PenKind;
          color: string;
          shortcut?: string;
        }[];
      };
      change: (id: string) => void | Promise<void>;
      closeOnChange?: boolean;
    }
  | {
      /** Shape buttons grouped as closed shapes, connectors and table. */
      kind: "shape-presets";
      id: string;
      groups: readonly (readonly { id: ShapeMode; label: string }[])[];
      read: () => { mode: ShapeMode; tableSize: GridSize };
      change: (mode: ShapeMode) => void;
      tableOptions: readonly Control[];
    }
  | {
      /** A rows-by-columns picker with pointer and keyboard preview. */
      kind: "grid-size";
      id: string;
      label: string;
      rows: number;
      columns: number;
      read: () => GridSize;
      change: (size: GridSize) => void;
    }
  | {
      /** The host's shared colour picker, with a compact invoking control. */
      kind: "color-picker";
      id: string;
      label: string;
      presentation?: "detail";
      read: () => {
        current: string | null;
        extra: readonly string[];
        recent: readonly string[];
        notebook: readonly string[];
        allowNone?: boolean;
      };
      change: (color: string | null, custom: boolean) => void;
      pickFromPage?: () => void;
      /** Keep the picker open for editing several values. Defaults to closing. */
      closeOnChange?: boolean;
    }
  | {
      /** A row of accessible illustrated choices. */
      kind: "shape-style-choices";
      id: string;
      label: string;
      choices: readonly {
        id: string;
        label: string;
        graphic:
          | { kind: "fill"; value: "none" | "soft" | "solid" }
          | { kind: "line"; value: "solid" | "dash" | "dot" }
          | { kind: "head"; end: "start" | "end"; value: "none" | "open" | "filled" };
      }[];
      read: () => { selected: string; color: string };
      change: (id: string) => void;
    }
  | {
      /** Host-drawn choices with optional text, typography and familiar editing glyphs. */
      kind: "option-choices";
      id: string;
      label: string;
      layout: "row" | "grid" | "list" | "presets";
      choices: readonly {
        id: string;
        label: string;
        text?: string;
        font?: TextFont;
        sample?: TextStyle;
        graphic?:
          | { kind: "alignment"; value: TextAlign }
          | { kind: "list"; value: TextListKind }
          | { kind: "border-width"; value: number | null }
          | { kind: "corner"; value: number };
      }[];
      read: () => readonly string[];
      change: (id: string) => void;
      closeOnChange?: boolean;
    }
  | {
      /** Logarithmic size slider with a non-persistent preview until release. */
      kind: "preview-size";
      id: string;
      label: string;
      min: number;
      max: number;
      steps: number;
      read: () => number;
      preview: (value: number | null) => void;
      change: (value: number) => void;
    }
  | { kind: "toolbar-label" | "divider"; id: string; label?: string }
  | {
      /** A menu of mutually exclusive switches, with an all-off value. */
      kind: "switch-menu";
      id: string;
      label: string;
      heading: string;
      hint?: string;
      presentation?: "button" | "list";
      fallback: { id: string; label: string; icon: string };
      choices: readonly { id: string; label: string; currentLabel: string; icon: string }[];
      read: () => string;
      change: (value: string) => void | Promise<void>;
    }
  | {
      kind: "note";
      id: string;
      text: string;
      icon?: string;
      tone?: "muted" | "danger";
    }
  | {
      kind: "select";
      id: string;
      label: string;
      choices: readonly { id: string; label: string }[];
      read: () => string;
      change: (value: string) => void | Promise<void>;
      hint?: string;
      /** Compact toolbar row instead of an Obsidian settings row. */
      compact?: boolean;
      ariaLabel?: string;
    }
  | {
      /** Read-only text, rendered as Obsidian markdown. */
      kind: "markdown";
      id: string;
      markdown: string;
    }
  | {
      kind: "group";
      id: string;
      label: string;
      presentation?: "switch-list" | "toolbar-row";
      children: readonly Control[];
    }
  | {
      /** An item-attached submenu, rendered and dismissed by the host. */
      kind: "submenu";
      id: string;
      label: string;
      children: readonly Control[];
      presentation?: "link" | "icon" | "pen" | "shape-style" | "text";
      icon?: string;
      heading?: () => string;
      graphic?: () => { style: PenKind; color: string; label: string };
      shapeGraphic?: () => { style: ShapeStyle; color: string };
      textGraphic?: () => TextMenuGraphic;
    };

/**
 * An element a host panel lends to a `mount` control. Draw into `element`
 * with the DOM (Obsidian's element helpers are available); everything drawn
 * is the plugin's until the panel closes.
 */
export interface HostMount {
  /** Empty when `render` is called. */
  readonly element: HTMLElement;
  /** Where floating content (previews, drag ghosts) may go, above the panel. */
  readonly overlay: HTMLElement;
  /** Draw the Lucide icon `name` into `el`. */
  icon(el: HTMLElement, name: string): void;
  /**
   * Draw FineNotes' colour mixer into `el`, starting at `initial` (`#rrggbb`).
   * `use` gets the colour, lowercase, only when the user confirms it with
   * the mixer's +, so dragging never picks a colour half way.
   */
  colorMixer(el: HTMLElement, initial: string, use: (color: string) => void): void;
  /** Close the panel, as picking a choice does. */
  close(): void;
  /**
   * Run `cleanup` when the panel closes, the view goes away or the plugin
   * stops — clear timers and listeners here. Runs even after the plugin
   * stopped; a throw is logged.
   */
  onClose(cleanup: () => void): void;
  /** Wrap a DOM event handler: a throw or rejection is reported and stops the plugin. */
  guard<Args extends unknown[]>(
    handler: (...args: Args) => void | Promise<void>,
  ): (...args: Args) => void;
  /** Redraw the panel's other host controls (their `read` runs again). */
  refresh(): void;
}

/** A radial pen-menu slot a built-in plugin fills; each is reserved for one plugin. */
export type CompanionPaletteSlot = "stickers" | "sticky";

/** One choice of a companion palette. */
export interface CompanionPaletteItem {
  id: string;
  /** Accessible label. */
  label: string;
  /** A standalone `<svg>` document, drawn inline. */
  svg: string;
  /** For the `sticky` slot: the paper colour, `#rrggbb`. */
  color?: string;
}

/**
 * The palette behind a radial pen-menu button. The host draws it: a grid of
 * choices for `stickers`, peelable papers that may be dragged onto the page
 * for `sticky`. The button is hidden while no plugin fills its slot.
 */
export interface CompanionPaletteContribution {
  slot: CompanionPaletteSlot;
  /** The choices, read each time the palette opens. `ink` is the toolbar's colour. */
  items(view: ViewContext, ink: { color: string }): readonly CompanionPaletteItem[];
  /** `at` is the screen point a choice was dragged to, or null for a tap. */
  choose(
    view: ViewContext,
    id: string,
    at: Point | null,
    ink: { color: string },
  ): void | Promise<void>;
}

/**
 * An action the user can place in the menu strip, a submenu or More via
 * "Customize menu strip". New items start in the catalogue, not on the strip.
 */
export interface ToolbarContribution {
  /** Namespaced id; also the id saved in the user's toolbar layout. */
  id: ContributionId;
  label: string;
  /** Accessible title for its options, when different from the button label. */
  optionsTitle?: string;
  /** A Lucide icon name. */
  icon: string;
  /** Existing layout id reserved for this built-in contribution. */
  legacyToolbarId?: string;
  /** Hide the item in the restricted practice-page toolbar. */
  hideInPractice?: boolean;
  /** Omit the visual caret while retaining keyboard and accessibility behavior. */
  showCaret?: boolean;
  /**
   * What a tap does: run one of the plugin's own commands with the notebook
   * view it was tapped in, run a view-specific action, pick a drawing tool
   * (a second tap opens its options), or show plugin-owned controls.
   */
  action:
    | { command: ContributionId }
    | { tool: ContributionId }
    | { run: (view: ViewContext) => void | Promise<void> }
    | { menu: (view: ViewContext) => readonly Control[] }
    | {
        accessory: {
          active: (view: ViewContext) => boolean;
          activate: (view: ViewContext) => void;
          options: (view: ViewContext) => readonly Control[];
        };
      }
    | {
        selectable: {
          active: (view: ViewContext) => boolean;
          activate: (view: ViewContext) => void;
          options: (view: ViewContext) => readonly Control[];
        };
      };
}

/** An action on a page selected in the sidebar. */
export interface PageActionContribution {
  id: ContributionId;
  /** One action may also be invoked by the page thumbnail's ribbon. */
  slot?: "page-ribbon" | "contents-title" | "contents-remove" | "add-page";
  /** Position relative to the sidebar's page-detail actions. */
  section?:
    | "primary"
    | "contents"
    | "after-contents"
    | "after-details"
    | "add"
    | "template"
    | "after-add"
    | "after-template"
    | "destructive";
  /** Offer the action in the restricted practice-page menu. */
  showInPractice?: boolean;
  describe(
    view: ViewContext,
    page: PageSnapshot,
  ): {
    label: string;
    icon: string;
    warning?: boolean;
    disabled?: boolean;
    contentsLabel?: string;
  } | null;
  run?(view: ViewContext, page: PageSnapshot): void | Promise<void>;
  /** Item-attached options, resolved against the same opaque page identity. */
  menu?(view: ViewContext, page: PageSnapshot): readonly Control[];
}

/** An action on a heading within a page's contents. */
export interface SectionActionContribution {
  id: ContributionId;
  label: string;
  icon: string;
  run(view: ViewContext, page: PageSnapshot, section: SectionSnapshot): void | Promise<void>;
}

/** An existing sidebar selection-bar action, owned by one plugin. */
export type PageSelectionSlot =
  "move-start" | "move-end" | "move-to" | "duplicate" | "bookmark" | "delete";

export interface PageSelectionActionContribution {
  id: ContributionId;
  slot: PageSelectionSlot;
  run(view: ViewContext, pages: readonly PageSnapshot[]): void | Promise<void>;
}

export interface PageMoveContribution {
  id: ContributionId;
  run(view: ViewContext, pages: readonly PageSnapshot[], gap: number): void | Promise<void>;
}

export interface UiService {
  /** Own the content editor menu; the host binds operations to a live target. */
  editingActions(item: EditingActionsContribution): Disposable;
  /** Fill the notebook settings' existing header and page-number section. */
  notebookFurniture(controls: (view: ViewContext) => readonly Control[]): Disposable;
  /** Show owned controls at the currently invoking toolbar/control anchor. */
  openToolbarMenu(
    view: ViewContext,
    id: ContributionId,
    title: string,
    controls: readonly Control[],
  ): Disposable;
  /** Throws `DuplicateContribution` for a taken id. */
  toolbar(item: ToolbarContribution): Disposable;
  /** Contribute an action to the sidebar's page menu. */
  pageAction(item: PageActionContribution): Disposable;
  /** Own an action in the existing multi-page selection bar. */
  pageSelectionAction(item: PageSelectionActionContribution): Disposable;
  /** Own page drag reordering in the sidebar. */
  pageMove(item: PageMoveContribution): Disposable;
  /** Ask a view-scoped yes/no question; closing the view or plugin answers no. */
  confirm(
    view: ViewContext,
    options: { title: string; message: string; cta: string; warning?: boolean },
  ): Promise<boolean>;
  /** Contribute an action to a contents heading's menu. */
  sectionAction(item: SectionActionContribution): Disposable;
  /** Prompt for a page or section title with the host's contents dialog. */
  promptContentsTitle(
    view: ViewContext,
    options: {
      index: number;
      current?: string;
      section?: boolean;
      submit: (title: string) => void;
    },
  ): Disposable;
  /**
   * Show a host dialog. With a view, it closes when that view goes away;
   * without one, it closes when the plugin stops. Dispose to close it early.
   */
  openDialog(
    view: ViewContext | null,
    title: string,
    controls: readonly Control[],
    options?: DialogOptions,
  ): Disposable;
  /** A short, transient message. */
  notice(message: string): void;
  /** Fill a radial pen-menu slot reserved for this plugin; `PermissionDenied` otherwise. */
  companionPalette(palette: CompanionPaletteContribution): Disposable;
  /**
   * Open a window floating over the notebook view: moved by its title bar,
   * sized from its corner, kept inside the view, and closed by its cross.
   * `render` draws its content into `mount.element`, before
   * `floatingWindow` returns. The window closes when the handle is disposed,
   * the view goes away or the plugin stops; `mount.onClose` cleanups run
   * then, even after the plugin stopped. Needs the `ui` capability; a host
   * without floating windows refuses with `Unsupported`.
   */
  floatingWindow(
    view: ViewContext,
    options: FloatingWindowOptions,
    render: (mount: FloatingWindowMount) => void,
  ): FloatingWindowHandle;
}

/** A floating window's frame. */
export interface FloatingWindowOptions {
  /**
   * The window's class, `finenotes-x-…`, and the stem of its parts'
   * classes (`-bar`, `-title`, `-button`, `-body`, `-grip`) for its styles.
   */
  className: string;
  title: string;
  /** The window's accessible name. */
  label: string;
  /** The close cross's label. */
  closeLabel?: string;
  /** Offer Minimise (to a pill a tap opens again). */
  minimise?: boolean;
  /** The smallest it may be sized to, px. */
  min?: { w: number; h: number };
  /** Where it opens the first time, for a view of `bounds`. */
  firstPlace?: (bounds: { w: number; h: number }) => FloatingPlace;
  /** Where it was left; null for {@link firstPlace}. */
  place: () => FloatingPlace | null;
  /** It moved, was resized or (un)minimised. */
  savePlace: (place: FloatingPlace) => void;
  /** One of the plugin's own toolbar items, shown active while the window is open. */
  toolbarItem?: ContributionId;
  /** The window closed, whatever closed it. */
  closed?: () => void;
}

/** What a floating window lends its plugin: a mount, and the window's state. */
export interface FloatingWindowMount extends HostMount {
  /** Whether the window is folded to its pill. */
  isMinimised(): boolean;
  /** Whether `target` is inside the window (its bar included). */
  contains(target: Node | null): boolean;
}

export interface FloatingWindowHandle extends Disposable {
  /** False once the window closed. */
  readonly isOpen: boolean;
  /** Show it again where it was: out of its pill, with a small bump. */
  raise(): void;
}

/** How a host dialog is shown. */
export interface DialogOptions {
  /** `"wide"` for a browser of large previews; the default suits a few rows of settings. */
  width?: "normal" | "wide";
}

/** One saved value of a plugin. Survives restarts and syncs with the vault's settings. */
export interface ValueStore<T> {
  get(): T;
  /**
   * Save a new value. Throws `InvalidInput` for a value that is not plain
   * JSON or is too large, and when the saved value could not be decoded
   * (it is kept as it was rather than overwritten).
   */
  set(value: T): Promise<void>;
  /** Called after every `set`. Ends with the plugin, or when disposed. */
  subscribe(listener: (value: T) => void): Disposable;
}

export interface StorageService {
  /**
   * The plugin's value under `key` (lowercase letters, digits, `-`, `_`, `.`).
   * `decode` turns what was saved into a `T` and should repair what it can;
   * nothing saved yet gives `fallback`.
   */
  open<T extends JsonValue>(
    key: string,
    fallback: T,
    decode: (saved: JsonValue) => T,
  ): Promise<ValueStore<T>>;
}

/** A value kept beside one notebook, with a revision shared by its companion file. */
export interface DocumentValueStore<T> {
  get(): T;
  readonly revision: number;
  readonly hasOverride: boolean;
  /** Refuses a stale revision; only the companion file is written. */
  update(value: T, expectedRevision: number): Promise<void>;
  /** Saves the value with a persistent companion-only undo step. */
  setUndoable(value: T, expectedRevision: number): Promise<void>;
  clear(expectedRevision: number): Promise<void>;
  subscribe(listener: (value: T) => void): Disposable;
}

export interface DocumentStorageService {
  open<T extends JsonValue>(
    view: ViewContext,
    key: string,
    fallback: T,
    decode: (saved: JsonValue) => T,
  ): Promise<DocumentValueStore<T>>;
  /** Replays a companion settings edit, independent of notebook ink history. */
  undo(view: ViewContext): Promise<void>;
  redo(view: ViewContext): Promise<void>;
}

/** The host's pen types. Pressure, smoothing and the stroke pipeline stay the host's. */
export type PenKind = "fountain" | "ball" | "brush" | "calligraphy" | "highlighter";

/** What a drawing tool writes with. */
export interface DrawingSettings {
  pen: PenKind;
  /** `#rrggbb`. */
  color: string;
  /** Stroke width before the pen type's own multiplier, in mm (0 < width <= 5). */
  widthMm: number;
}

/** A drawing tool: a named pen recipe the host's stroke pipeline writes with. */
export interface DrawingToolSpec {
  id: ContributionId;
  label: string;
  /** Read when the tool is picked or refreshed. */
  settings: () => DrawingSettings;
  /** Shown in a popover under the tool's toolbar item when it is tapped again. */
  options?: () => readonly Control[];
}

export interface ToolService {
  /** Throws `DuplicateContribution` for a taken id. */
  registerDrawing(spec: DrawingToolSpec): Disposable;
  /** Pick the tool in `view`. Throws `InvalidInput` for bad settings. */
  select(view: ViewContext, id: ContributionId): void;
  /** The tool's settings changed: apply them in every view where it is still in hand. */
  refresh(id: ContributionId): void;
}

export interface PageSnapshot {
  readonly id: PageHandle;
  readonly index: number;
  readonly count: number;
  readonly canReorder: boolean;
  readonly canDuplicate: boolean;
  readonly bookmarked: boolean;
  readonly title?: string;
  /** Whether this page offers bookmark operations, independent of read-only state. */
  readonly canBookmark: boolean;
  readonly tabbed: boolean;
  readonly canTab: boolean;
  readonly canAdd?: boolean;
  readonly canChangeTemplate?: boolean;
  readonly canChangeCover?: boolean;
}

/** A view-scoped handle and title for a heading in a page. */
export interface SectionSnapshot {
  readonly id: string;
  readonly title: string;
}

/** Immutable values from one open document generation. Version 1 is additive-only. */
export interface DocumentSnapshot {
  readonly version: 1;
  readonly revision: number;
  readonly pages: readonly PageSnapshot[];
}

/** Bounded page details for inspection; element arrays and ink samples stay in Core. */
export interface PageInspection {
  readonly version: 1;
  readonly page: PageSnapshot;
  readonly geometry: { readonly width: number; readonly height: number };
  readonly cover: boolean;
  readonly strokes: number;
  readonly images: number;
  readonly tables: number;
  readonly graphs: number;
  readonly comments: number;
  readonly sections: readonly SectionSnapshot[];
  readonly textBoxes: readonly {
    readonly id: TextBoxHandle;
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly fontSize: number;
    readonly color: string;
  }[];
}

/** Declarative edits that Core validates and records as one notebook history step. */
export type DocumentEditIntent =
  | { readonly kind: "bookmark"; readonly page: PageHandle; readonly bookmarked: boolean }
  | { readonly kind: "set-page-title"; readonly page: PageHandle; readonly title: string | null }
  | { readonly kind: "set-page-tab"; readonly page: PageHandle; readonly tabbed: boolean }
  | { readonly kind: "add-page"; readonly after: PageHandle }
  | {
      readonly kind: "set-text";
      readonly page: PageHandle;
      readonly textBox: TextBoxHandle;
      readonly text: string;
    }
  | {
      readonly kind: "add-text";
      readonly page: PageHandle;
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly fontSize: number;
      readonly color: string;
    };

export interface DocumentEditReceipt {
  readonly version: 1;
  readonly revision: number;
  readonly changedPages: readonly PageHandle[];
}

export type DocumentEvent =
  | {
      readonly version: 1;
      readonly kind: "document.changed";
      readonly revision: number;
      readonly pages: readonly PageHandle[];
      readonly cause: "edit" | "undo" | "redo" | "reload";
    }
  | {
      readonly version: 1;
      readonly kind: "page.added" | "page.removed" | "page.moved";
      readonly revision: number;
      readonly page: PageHandle;
      readonly index: number;
      readonly previousIndex?: number;
    }
  | {
      readonly version: 1;
      readonly kind: "page.active" | "selection.changed";
      readonly revision: number;
      readonly page: PageHandle | null;
      readonly selected?: boolean;
    };

export interface DocumentService {
  /** A detached page list and current ink revision; no internal arrays escape. */
  snapshot(view: ViewContext): DocumentSnapshot;
  page(view: ViewContext, page: PageHandle): PageSnapshot;
  inspectPage(view: ViewContext, page: PageHandle): PageInspection;
  /** Validates every intent and revision before one host-owned undo step. */
  commit(
    view: ViewContext,
    request: { label: string; expectedRevision: number; intents: readonly DocumentEditIntent[] },
  ): DocumentEditReceipt;
  undo(view: ViewContext): void;
  redo(view: ViewContext): void;
  /** The subscription ends with this document, view, or plugin. */
  subscribe(view: ViewContext, listener: (event: DocumentEvent) => void): Disposable;
  /** Existing notebook header and page numbers remain ink metadata. */
  furniture(view: ViewContext): { header?: string; numbers?: "center" | "right" };
  /** One host-owned notebook undo step. */
  setFurniture(view: ViewContext, value: { header?: string; numbers?: "center" | "right" }): void;
  /** The current page, or null if none is available. */
  currentPage(view: ViewContext): PageSnapshot | null;
  /** Set a bookmark as one undoable edit; throws when the page cannot be edited. */
  setPageBookmark(view: ViewContext, page: PageHandle, bookmarked: boolean): void;
  /** Add or remove a page tab as one undoable edit. */
  setPageTab(view: ViewContext, page: PageHandle, tabbed: boolean): void;
  /** Clear the page's strokes as one undoable edit. */
  clearPage(view: ViewContext, page: PageHandle): void;
  /** Move a page one place as one undoable edit. */
  movePage(view: ViewContext, page: PageHandle, direction: "up" | "down"): void;
  /** Duplicate a page after itself as one undoable edit. */
  duplicatePage(view: ViewContext, page: PageHandle): void;
  /** Delete a page as one undoable edit, leaving at least one page. */
  deletePage(view: ViewContext, page: PageHandle): void;
  /** Check that the page can be edited before opening an editing dialog. */
  assertPageEditable(view: ViewContext, page: PageHandle): void;
  /** Set or remove a page title as one undoable edit. */
  setPageTitle(view: ViewContext, page: PageHandle, title: string | null): void;
  /** Rename or remove a heading as one undoable edit. */
  setSectionTitle(view: ViewContext, page: PageHandle, section: string, title: string | null): void;
  /** Copy a link to this page, including its current position. */
  copyPageLink(view: ViewContext, page: PageHandle): void;
  /** Host-controlled transfer picker and cross-notebook copy/move. */
  choosePageTransfer(view: ViewContext, pages: readonly PageHandle[]): void;
  /** One revision-checked, undoable edit to the selected pages. */
  editPages(
    view: ViewContext,
    request: {
      readonly operation:
        "move-start" | "move-end" | "move-gap" | "duplicate" | "bookmark" | "delete";
      readonly pages: readonly PageHandle[];
      readonly expectedRevision: number;
      readonly gap?: number;
    },
  ): DocumentEditReceipt;
}

export type SelectionMode = "freehand" | "rect" | "lines" | "single";

/** A host tool whose interaction and rendering remain in FineNotes. */
export type NativeTool = "pen" | "select" | "laser" | "eraser" | "shape" | "text";

export interface NativeToolService {
  /** Own this tool in the view until the plugin stops or the view closes. */
  own(view: ViewContext, tool: NativeTool): void;
  active(view: ViewContext, tool: NativeTool): boolean;
  select(view: ViewContext, tool: NativeTool): void;
}

/** Persistent options for the host-owned selection tool. */
/** One selection pointer phase, with host-owned geometry and editing. */
export interface SelectionGestureJob {
  readonly current: boolean;
  readonly phase: "down" | "move" | "up" | "cancel";
  start(): void;
  move(): void;
  finish(): void;
}

/** The host retains selected content and exposes only bounded outcomes. */
export interface SelectionFinishJob {
  readonly current: boolean;
  readonly mode: SelectionMode;
  readonly held: boolean;
  readonly hasSpace: boolean;
  readonly hasPolygon: boolean;
  readonly small: boolean;
  readonly protection: boolean;
  readonly smartClip: boolean;
  tap(point: "start" | "end"): void;
  insertSpace(): void;
  protect(): void;
  clip(): void;
  lines(): void;
  region(): void;
}

/** Geometry facts for choosing a lasso mode without exposing page content. */
export interface SelectionStartContext {
  readonly requested: SelectionMode;
  readonly forcedRectangle: boolean;
  readonly hasLines: boolean;
  readonly hasLine: boolean;
  readonly hasSpaceTarget: boolean;
}

export interface SelectionStartDecision {
  readonly mode: SelectionMode;
  readonly useSpace: boolean;
  readonly warnNoLines: boolean;
}

/** A lasso move without exposing calibrated points or document content. */
export interface SelectionMoveJob {
  readonly current: boolean;
  readonly mode: SelectionMode;
  readonly held: boolean;
  readonly moved: boolean;
  readonly hasSpace: boolean;
  readonly smartClip: boolean;
  stopPress(): void;
  addPoints(): void;
  updatePoint(): void;
  dragSpace(): void;
  previewClip(): void;
  previewLasso(): void;
}

/** A tap can test host-owned targets without exposing their content. */
export interface SelectionTapJob {
  readonly current: boolean;
  parkedText(): boolean;
  heldText(): boolean;
  prepare(): boolean;
  text(): boolean;
  stroke(): boolean;
  graph(): boolean;
  table(): boolean;
  image(): boolean;
}

export type SelectionItemKind = "strokes" | "images" | "textBoxes" | "tables" | "graphs";

/** Collect one selection using host-owned hit tests and content. */
export interface SelectionCollectJob {
  readonly current: boolean;
  readonly filter: Readonly<{
    handwriting: boolean;
    shapes: boolean;
    arrows: boolean;
    images: boolean;
    textBoxes: boolean;
    tables: boolean;
    graphs: boolean;
  }>;
  collect(kind: SelectionItemKind): void;
  finish(): void;
}

/** Cut or delete the current group without exposing notebook elements. */
export interface SelectionEditJob {
  readonly current: boolean;
  readonly action: "cut" | "delete";
  copy(): boolean;
  remove(): boolean;
  taken(): void;
}

/** Move a selected group using host-owned geometry and preview operations. */
export interface SelectionTransformJob {
  readonly current: boolean;
  readonly kind: "rotate" | "scale" | "translate";
  readonly lifted: boolean;
  rotate(): void;
  scale(): void;
  translate(): void;
  lift(): void;
  paint(): void;
}

/** Commit a finished transform through host-owned history. */
export interface SelectionCommitJob {
  readonly current: boolean;
  readonly kind: "rotate" | "scale" | "translate";
  readonly commit: boolean;
  readonly changed: boolean;
  readonly pageExists: boolean;
  rotate(): void;
  scale(): void;
  translate(): void;
}

/** Copy every selected element category without exposing notebook contents. */
export interface SelectionCopyJob {
  readonly current: boolean;
  collect(kind: SelectionItemKind): void;
  finish(): boolean;
}

export interface SelectionGestureHandler {
  gesture(job: SelectionGestureJob): void;
  finish(job: SelectionFinishJob): void;
  start(context: SelectionStartContext): SelectionStartDecision | null;
  move(job: SelectionMoveJob): void;
  tap(job: SelectionTapJob): void;
  collect(job: SelectionCollectJob): void;
  edit(job: SelectionEditJob): void;
  transform(job: SelectionTransformJob): void;
  commit(job: SelectionCommitJob): void;
  copy(job: SelectionCopyJob): boolean;
  paste(job: SelectionPasteJob): boolean;
}

export interface SelectionService {
  registerGesture(view: ViewContext, handler: SelectionGestureHandler): Disposable;
  mode(view: ViewContext): SelectionMode;
  setMode(view: ViewContext, mode: SelectionMode): void;
}

export type EraserMode = "standard" | "stroke" | "ruled";
export type EraserFilter = "all" | "highlighter" | "pen";

/** One calibrated eraser sample; the host owns hit testing and preview. */
export interface EraserDabJob {
  readonly current: boolean;
  readonly mode: EraserMode;
  readonly first: boolean;
  readonly ruled: boolean;
  startRuled(): void;
  sweep(mode: EraserMode): boolean;
}

/** One pointer-event phase; the host retains samples, previews and history. */
export interface EraserGestureJob {
  readonly current: boolean;
  readonly phase: "down" | "move" | "up" | "cancel";
  reset(): void;
  dab(): boolean;
  repaint(): void;
  commit(): void;
  end(): void;
}

/** Persistent eraser options, expressed in page pixels. */
export interface EraserSnapshot {
  mode: EraserMode;
  size: number;
  filter: EraserFilter;
  quickSizes: readonly number[];
  presets: readonly number[];
  stops: readonly number[];
  defaultSize: number;
  previewScale: number;
}

export interface EraserService {
  registerDab(view: ViewContext, run: (job: EraserDabJob) => boolean): Disposable;
  registerGesture(view: ViewContext, run: (job: EraserGestureJob) => void): Disposable;
  read(view: ViewContext): EraserSnapshot;
  setMode(view: ViewContext, mode: EraserMode): void;
  setSize(view: ViewContext, size: number): void;
  setFilter(view: ViewContext, filter: EraserFilter): void;
  formatSize(size: number): string;
}

/** A pen's stored ink and width in page pixels, before its nib multiplier. */
export interface PenPreset {
  type: PenKind;
  color: string;
  size: number;
}

export interface PenGestureSettings {
  scribbleErase: boolean;
  scribbleErasesAll: boolean;
  circleLasso: boolean;
  straightenLines: boolean;
  rotateStrokesToDegree: boolean;
  rotationDegrees: number;
}

/** The current pen and the host-owned preferences used to edit it. */
export interface PenSnapshot {
  mainSelected: boolean;
  practice: boolean;
  pen: PenPreset;
  typeColors: Readonly<Record<PenKind, string>>;
  swatches: readonly { color: string; slot: number; locked: boolean }[];
  canPin: boolean;
  themeColor: string;
  quickWidths: readonly number[];
  widthPresets: readonly number[];
  widthStops: readonly number[];
  defaultWidth: number;
  widthFloor: number;
  strokeScale: number;
  previewScale: number;
  autoShape: boolean;
  stabilization: number;
  canStabilize: boolean;
  gestures: PenGestureSettings;
  savedPens: readonly PenPreset[];
  savedMatches: readonly number[];
  canSave: boolean;
  canEditSaved: boolean;
}

/** Changes to the host-owned pen state; none modify notebook content. */
export type PenChange =
  | { kind: "select-main" }
  | { kind: "type"; value: PenKind }
  | { kind: "color"; value: string }
  | { kind: "width"; value: number }
  | { kind: "auto-shape"; value: boolean }
  | { kind: "color-pin"; slot: number; value: string | null }
  | { kind: "stabilization"; value: number }
  | { kind: "gestures"; value: Partial<PenGestureSettings> }
  | { kind: "save-current" }
  | { kind: "select-saved"; index: number }
  | { kind: "edit-saved" };

export type PenGestureKind =
  | "auto-shape"
  | "hold-shape"
  | "scribble"
  | "circle"
  | "straighten"
  | "highlighter-straighten"
  | "recognized-line";

export interface PenGestureContext {
  readonly kind: PenGestureKind;
  readonly enabled: boolean;
  readonly practice: boolean;
}

/** Start ink or an existing highlighter text mark on the current page. */
export interface PenStartJob {
  readonly current: boolean;
  textMark(): boolean;
  beginInk(): void;
}

export interface PenService {
  registerStart(view: ViewContext, run: (job: PenStartJob) => void): Disposable;
  registerGesturePolicy(
    view: ViewContext,
    decide: (context: PenGestureContext) => boolean,
  ): Disposable;
  read(view: ViewContext): PenSnapshot;
  change(view: ViewContext, change: PenChange): void;
  formatWidth(width: number): string;
  formatPreset(preset: PenPreset): string;
}

export type ShapeMode =
  "rect" | "ellipse" | "triangle" | "diamond" | "roundrect" | "star" | "line" | "arrow" | "table";
export interface GridSize {
  rows: number;
  cols: number;
}
export interface ShapeStyle {
  fill?: "soft" | "solid";
  dash?: "dash" | "dot";
  round?: boolean;
  heads?: { start?: "open" | "filled"; end?: "open" | "filled" };
}
export interface ShapeSnapshot {
  mode: ShapeMode;
  color: string;
  style: ShapeStyle;
  tableSize: GridSize;
  tableMax: GridSize;
  tableHeader: boolean;
  extraColors: readonly string[];
  recentColors: readonly string[];
  notebookColors: readonly string[];
  canPickFromPage: boolean;
}
export type ShapeChange =
  | { kind: "mode"; value: ShapeMode }
  | { kind: "color"; value: string; remember?: boolean }
  | { kind: "style"; value: ShapeStyle }
  | { kind: "table-size"; value: GridSize }
  | { kind: "table-header"; value: boolean };

/** A preset shape pointer phase, with host-owned geometry and history. */
export interface ShapePresetJob {
  readonly current: boolean;
  readonly phase: "down" | "move" | "up" | "cancel";
  readonly mode: ShapeMode;
  start(): void;
  move(): void;
  finish(): void;
}

export interface ShapeService {
  registerPreset(view: ViewContext, run: (job: ShapePresetJob) => void): Disposable;
  read(view: ViewContext): ShapeSnapshot;
  change(view: ViewContext, change: ShapeChange): void;
  pickColorFromPage(view: ViewContext): void;
}

export type TextFont = "sans" | "serif" | "times" | "mono" | "verdana" | "trebuchet";
export type TextAlign = "left" | "center" | "right" | "justify";
export type TextListKind = "bullet" | "number" | "task";
export interface TextStyle {
  color: string;
  fontSize: number;
  font?: TextFont;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: TextAlign;
  lineHeight?: number;
  fill?: string;
  border?: { width: number; color: string };
  radius?: number;
  padding?: number;
  caps?: true;
}
export interface TextStylePatch {
  color?: string;
  fontSize?: number;
  font?: TextFont;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  align?: TextAlign;
  lineHeight?: number;
  fill?: string | null;
  borderWidth?: number | null;
  borderColor?: string;
  radius?: number | null;
  padding?: number | null;
  caps?: boolean;
}
export type TextMenuGraphic =
  | { kind: "preset" | "size"; value: string }
  | { kind: "font"; value: string; font: TextFont }
  | { kind: "color"; color: string }
  | { kind: "format"; active: boolean }
  | { kind: "alignment"; value: TextAlign }
  | { kind: "spacing" | "list"; disabled?: boolean }
  | { kind: "fill"; color?: string }
  | { kind: "border"; border?: TextStyle["border"]; rounded: boolean };
export interface TextSnapshot {
  style: TextStyle;
  target: boolean;
  pinned: boolean;
  selectedPreset: string | null;
  presets: readonly { id: string; label: string; patch: TextStylePatch; sample: TextStyle }[];
  fonts: readonly { id: TextFont; label: string }[];
  sizes: readonly number[];
  sizeRange: { min: number; max: number; steps: number };
  lineHeights: readonly number[];
  defaultLineHeight: number;
  fills: readonly string[];
  borderWidths: readonly number[];
  corners: readonly { label: string; radius: number }[];
  paddings: readonly { label: string; padding: number }[];
  extraColors: readonly string[];
  recentColors: readonly string[];
  notebookColors: readonly string[];
  canPickFromPage: boolean;
}
export type TextChange =
  | { kind: "style"; patch: TextStylePatch; rememberColor?: string }
  | { kind: "pinned"; value: boolean }
  | { kind: "list"; value: TextListKind }
  | { kind: "delete" };
export interface TextService {
  read(view: ViewContext): TextSnapshot;
  change(view: ViewContext, change: TextChange): void;
  previewSize(view: ViewContext, size: number | null): void;
  pickColorFromPage(view: ViewContext, target: "color" | "fill" | "borderColor"): void;
}

export type RulerKind = "ruler" | "triangle" | "protractor";
export type RulerTheme = "clear" | "light" | "dark" | "school";
export type RulerUnit = "cm" | "inch";
export type RulerDegreeSnap = "off" | 5 | 15 | 30 | 45;

/** Appearance and calibration of the host's drawing instrument. */
export interface RulerSettings {
  kind: RulerKind;
  theme: RulerTheme;
  unit: RulerUnit;
  degreeSnap: RulerDegreeSnap;
  scale: number;
}

export interface RulerSnapshot {
  readonly visible: boolean;
  readonly settings: RulerSettings;
}

export interface RulerPointerContext {
  readonly hit: boolean;
  readonly inkTool: boolean;
  readonly active: boolean;
}

export type RulerPointerRoute = "drag" | "guide" | "free";

export interface RulerMoveJob {
  readonly dragging: boolean;
  readonly guided: boolean;
  readonly zooming: boolean;
  dragRuler(): void;
  findObstruction(): number;
  stopBefore(index: number): void;
}

export interface RulerFinishJob {
  readonly guided: boolean;
  obstructed(): boolean;
  useLast(): void;
}

export interface RulerTouchJob {
  readonly phase: "pan" | "pinch" | "end";
  pan(): void;
  transform(): void;
  saveSettings(): void;
}

export interface RulerPointerHandler {
  /** Toggle the instrument from the pen companion menu. */
  toggle(): void;
  start(context: RulerPointerContext): RulerPointerRoute;
  move(job: RulerMoveJob): void;
  finish(job: RulerFinishJob): void;
  touch(job: RulerTouchJob): void;
}

/** Access to the host-owned, stylus-aware drawing instrument. */
export interface RulerService {
  registerPointer(view: ViewContext, handler: RulerPointerHandler): Disposable;
  read(view: ViewContext): RulerSnapshot;
  setVisible(view: ViewContext, visible: boolean): void;
  configure(view: ViewContext, settings: RulerSettings): void;
}

/**
 * Something the host paints for a plugin. Coordinates are in the space of
 * whoever asked: viewport CSS px for an overlay, page mm for a decoration.
 */
export type PaintPrimitive =
  | {
      kind: "path";
      points: readonly Point[];
      closed?: boolean;
      /** CSS colour of the outline; none if omitted. */
      stroke?: string;
      /** CSS colour of the inside; none if omitted. */
      fill?: string;
      /** Outline width in the primitive's units (default 1). */
      lineWidth?: number;
      /** 0 to 1 (default 1). */
      opacity?: number;
    }
  | {
      kind: "text";
      at: Point;
      text: string;
      /** In the primitive's units. */
      fontSize: number;
      color: string;
      opacity?: number;
      /** Clockwise about `at`. */
      rotationDeg?: number;
      /** Horizontal anchor (default "center"). */
      align?: "start" | "center" | "end";
    };

/** The viewport an overlay paints into, now. */
export interface ViewportFrame {
  /** CSS px. */
  readonly width: number;
  readonly height: number;
  /** CSS px per page mm at the current zoom. */
  readonly pxPerMm: number;
}

/** A press an overlay claimed; it follows the pointer until it lifts. */
export interface OverlayPress {
  move(point: Point): void;
  end(): void;
}

/** Screen chrome over the page, in viewport CSS px. Never saved or exported. */
export interface ViewportOverlay {
  paint(frame: ViewportFrame): readonly PaintPrimitive[];
  /**
   * A pointer went down at `point`. Return a press to take it away from the
   * page (no ink, no scroll), or null to let it through.
   */
  press?(point: Point, frame: ViewportFrame): OverlayPress | null;
}

/** A painted layer; ask for a repaint after its state changes. */
export interface LayerHandle extends Disposable {
  invalidate(): void;
}

export interface OverlayService {
  /** Released with the view binding at the latest. */
  add(view: ViewContext, overlay: ViewportOverlay): LayerHandle;
}

/** One page, as a decoration sees it. */
export interface PageInfo {
  /** 0-based position in the notebook. */
  readonly index: number;
  readonly count: number;
  readonly widthMm: number;
  readonly heightMm: number;
}

/**
 * Painted over every page on screen, in page mm, so it follows scroll and
 * zoom. Screen only for now: not part of the notebook, not exported.
 */
export interface PageDecoration {
  /** Screen is the default. Export and print must be requested explicitly. */
  targets?: readonly RenderTarget[];
  /** Paper furniture sits below page content; the default is above it. */
  placement?: "paper-furniture" | "above-content";
  paint(page: PageInfo, target: RenderTarget): readonly PaintPrimitive[];
}

export type RenderTarget = "screen" | "thumbnail" | "export" | "print";

export interface DecorationService {
  /** Released with the view binding at the latest. */
  add(view: ViewContext, decoration: PageDecoration): LayerHandle;
}

/**
 * Every service a plugin can ask for, by capability name. A capability must
 * be declared in the manifest before `service()` hands the service out.
 */
export interface ServiceMap {
  audio: AudioService;
  notebookImport: NotebookImportService;
  notebookExport: NotebookExportService;
  cloudAi: CloudAiService;
  handwriting: HandwritingService;
  search: SearchService;
  pickers: PickerService;
  assistance: AssistanceService;
  commands: CommandService;
  ui: UiService;
  storage: StorageService;
  documentStorage: DocumentStorageService;
  tools: ToolService;
  document: DocumentService;
  ruler: RulerService;
  nativeTools: NativeToolService;
  selection: SelectionService;
  eraser: EraserService;
  pen: PenService;
  shape: ShapeService;
  text: TextService;
  overlays: OverlayService;
  decorations: DecorationService;
  content: ContentService;
  preferences: PreferenceService;
  templates: TemplateService;
  calculator: CalculatorService;
}

export type Capability = keyof ServiceMap;

// ---------------------------------------------------------------- plugins

/** What a running plugin receives. Valid until the plugin is deactivated. */
export interface PluginContext {
  readonly id: PluginId;
  /** Released when the plugin is deactivated. */
  readonly resources: Resources;
  /** A declared service; throws `PermissionDenied` otherwise. */
  service<K extends Capability>(capability: K): ServiceMap[K];
  /**
   * Run `bind` for every open notebook view, now and later. Resources added
   * through `view.resources` are released when that view goes away.
   */
  onView(bind: (view: ViewContext) => void | Promise<void>): Disposable;
}

/** One running instance. Reloading creates a fresh one. */
export interface FineNotesPlugin {
  /**
   * Register contributions. They take effect together once this resolves;
   * if it throws, none of them do.
   */
  activate(context: PluginContext): void | Promise<void>;
  /** Release private resources not handed to `context.resources`. */
  deactivate?(): void | Promise<void>;
}

/** An entry of the plugin catalogue: the manifest plus a way to make instances. */
export interface PluginDefinition {
  manifest: PluginManifest;
  /** Independent of feature activation; the host owns this page's lifetime. */
  settings?: PluginSettingsProvider;
  create(): FineNotesPlugin;
}

export interface PluginSettingsContext {
  readonly ui?: SettingsUi;
  readonly resources: Resources;
  readonly storage: StorageService;
  /** Compatibility access to this plugin's reserved preferences, when declared. */
  readonly preferences?: PreferenceService;
  /** Available only when opening settings for a notebook. */
  readonly document: { view: ViewContext; storage: DocumentStorageService } | null;
}

/** Host-rendered specialized settings dialogs. Their handles belong to page resources. */
export interface SettingsUi {
  recentColors(recent: readonly string[], color: string): readonly string[];
  editPen(options: {
    pen: PenPreset;
    index: number | null;
    pens: readonly PenPreset[];
    highlighterAlpha: number;
    recent: readonly string[];
    palette: readonly string[];
    onCustomColor?: (color: string) => void;
    onSave: (pen: PenPreset) => void;
  }): Disposable;
  confirm(options: { title: string; message: string; cta: string; warning?: boolean }): {
    answer: Promise<boolean>;
    dispose(): void;
  };
  notice(message: string): void;
}

/** Shared Control definitions include standard inputs, sections and controlled mounts. */
export interface PluginSettingsProvider {
  scope: "global" | "document" | "both";
  open(context: PluginSettingsContext): readonly Control[] | Promise<readonly Control[]>;
}
import type { AssistanceService, MenuRow, PickerService, PreviewChoice } from "./pickers";
import type { ContentService, PreferenceService } from "./content";
import type { TemplateService } from "./templates";
import type { CalculatorService, FloatingPlace } from "./calculator";
