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
  /** One of the plugin's own commands, run with the notebook view it was tapped in. */
  action: { command: ContributionId };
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

/**
 * Every service a plugin can ask for, by capability name. A capability must
 * be declared in the manifest before `service()` hands the service out.
 */
export interface ServiceMap {
  commands: CommandService;
  ui: UiService;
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
