/**
 * Public contracts of the FineNotes plugin SDK (draft 0.1.0).
 *
 * Plugins import from `src/sdk` only — never from the view, toolbar, renderer
 * or Obsidian. A service is added here together with its first real consumer;
 * see docs/architecture/PLUGIN_SDK_SPEC.md for the planned catalogue.
 *
 * Pure types: no DOM, no Obsidian.
 */

export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

/** A plugin id: lowercase words joined by hyphens, e.g. `watermark`. */
export type PluginId = string;
/** A contribution id, namespaced by its plugin: `watermark/settings`. */
export type ContributionId = string;
/** Host-minted handle of an open notebook. Not a vault path. */
export type DocumentHandle = string;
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
  | "StaleContext"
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
  /** The plugin's own version, `major.minor.patch`. */
  version: string;
  /** Accepted SDK versions, e.g. `^0.1.0`. */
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
      kind: "action";
      id: string;
      label: string;
      run: () => void | Promise<void>;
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
    }
  | {
      kind: "toggle";
      id: string;
      label: string;
      read: () => boolean;
      change: (value: boolean) => void | Promise<void>;
    }
  | {
      kind: "text" | "color";
      id: string;
      label: string;
      read: () => string;
      change: (value: string) => void | Promise<void>;
    }
  | {
      kind: "select";
      id: string;
      label: string;
      choices: readonly { id: string; label: string }[];
      read: () => string;
      change: (value: string) => void | Promise<void>;
    }
  | {
      /** Read-only text, rendered as Obsidian markdown. */
      kind: "markdown";
      id: string;
      markdown: string;
    }
  | { kind: "group"; id: string; label: string; children: readonly Control[] };

/**
 * An action the user can place in the menu strip, a submenu or More via
 * "Customize menu strip". New items start in the catalogue, not on the strip.
 */
export interface ToolbarContribution {
  /** Namespaced id; also the id saved in the user's toolbar layout. */
  id: ContributionId;
  label: string;
  /** A Lucide icon name. */
  icon: string;
  /**
   * What a tap does: run one of the plugin's own commands with the notebook
   * view it was tapped in, pick one of its drawing tools (a second tap on
   * the tool in hand opens the tool's options), or show plugin-owned controls.
   */
  action:
    | { command: ContributionId }
    | { tool: ContributionId }
    | { menu: (view: ViewContext) => readonly Control[] };
}

export interface UiService {
  /** Throws `DuplicateContribution` for a taken id. */
  toolbar(item: ToolbarContribution): Disposable;
  /**
   * Show a host dialog. With a view, it closes when that view goes away;
   * without one, it closes when the plugin stops. Dispose to close it early.
   */
  openDialog(view: ViewContext | null, title: string, controls: readonly Control[]): Disposable;
  /** A short, transient message. */
  notice(message: string): void;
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
  paint(page: PageInfo): readonly PaintPrimitive[];
}

export interface DecorationService {
  /** Released with the view binding at the latest. */
  add(view: ViewContext, decoration: PageDecoration): LayerHandle;
}

/**
 * Every service a plugin can ask for, by capability name. A capability must
 * be declared in the manifest before `service()` hands the service out.
 */
export interface ServiceMap {
  commands: CommandService;
  ui: UiService;
  storage: StorageService;
  tools: ToolService;
  overlays: OverlayService;
  decorations: DecorationService;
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
  create(): FineNotesPlugin;
}
