/**
 * The plugin host: activates, deactivates and reloads the plugins of an
 * explicit catalogue, and owns everything they register.
 *
 * See docs/architecture/PLUGIN_LIFECYCLE.md. In short:
 *
 * - Contributions registered during `activate` are staged and take effect
 *   together once it resolves. If it throws, none of them ever do.
 * - Every registration belongs to the plugin's scope; deactivating disposes
 *   the view bindings, calls the plugin's `deactivate`, then disposes the rest.
 * - A plugin callback that throws is reported and its plugin stopped; other
 *   plugins keep running. Callbacks of a stopped plugin are never called again.
 * - Lifecycle changes run one at a time, in the order they were asked for.
 *
 * Services are not built in: the host is given a provider per capability,
 * which receives a {@link PluginSession} to register through.
 *
 * Pure: no DOM, no Obsidian.
 */

import { isPluginHostError, PluginHostError } from "../sdk/errors";
import type {
  Capability,
  Control,
  SettingsUi,
  Disposable,
  DocumentHandle,
  FineNotesPlugin,
  PluginContext,
  PluginDefinition,
  PluginId,
  PluginManifest,
  Resources,
  ServiceMap,
  ViewContext,
  ViewHandle,
} from "../sdk/types";
import { SDK_VERSION } from "../sdk/version";
import { blockedPlugins, requiredDependencies } from "./manifest";
import { CleanupError, Scope } from "./scope";

export type PluginState =
  /** Can never run in this session: bad manifest, API or dependency. */
  | "blocked"
  | "disabled"
  | "activating"
  | "active"
  | "deactivating"
  /** Stopped after an error; `enable` or `reload` retries with a fresh instance. */
  | "failed";

export interface PluginStatus {
  readonly hasSettings: boolean;
  readonly settingsScope?: "global" | "document" | "both";
  readonly id: PluginId;
  readonly name: string;
  readonly state: PluginState;
  readonly version: string;
  readonly api: string;
  readonly capabilities: readonly Capability[];
  readonly description?: string;
  readonly icon?: string;
  readonly author?: string;
  readonly category?: string;
  readonly dependencies?: PluginManifest["dependencies"];
  readonly error?: unknown;
}

/** Where a reported error happened. */
export type PluginPhase = "catalogue" | "activate" | "view" | "callback" | "deactivate" | "cleanup";

export interface PluginProblem {
  readonly pluginId: PluginId;
  readonly phase: PluginPhase;
  readonly error: unknown;
}

/**
 * What a service provider gets for one plugin activation. Services register
 * through it so registrations are staged, owned and revoked by the host.
 */
export interface PluginSession {
  readonly pluginId: PluginId;
  /** The activation's lifetime. */
  readonly resources: Resources;
  /**
   * Install a contribution: now if the plugin is active, or when activation
   * succeeds if it is still activating. `install` returns what undoes it.
   * Throws `StaleContext` once the plugin has stopped.
   */
  contribute(install: () => Disposable): Disposable;
  /**
   * Wrap a plugin callback the host will call. A throw (or rejection) is
   * reported and stops the plugin; after the plugin stopped the wrapper
   * returns `undefined` without calling anything.
   */
  readonly guard: <Args extends unknown[], Result>(
    callback: (...args: Args) => Result,
  ) => (...args: Args) => Result | undefined;
  /** Whether the plugin still runs and `view` still shows the same document. */
  isCurrent(view: ViewContext): boolean;
  /** Resources tied to the view itself, rather than its current document. */
  viewResources(view: ViewContext): Resources;
  /**
   * The plugin's context for an open view, for callbacks the host starts
   * itself (a command, a toolbar tap). Null for no view, an unknown view or
   * a stopped plugin. Its resources are released with the view binding.
   */
  viewContext(view: ViewHandle | null): ViewContext | null;
}

export type ServiceProviders = {
  [K in Capability]?: (session: PluginSession) => ServiceMap[K];
};

export interface PluginHostOptions {
  settingsUi?: SettingsUi;
  definitions: readonly PluginDefinition[];
  services: ServiceProviders;
  /** Every error the host catches, for diagnostics and user feedback. */
  report: (problem: PluginProblem) => void;
  /** Whether a plugin starts enabled. Default: all. */
  isEnabled?: (id: PluginId) => boolean;
  /** Whether the host grants a declared capability. Default: all. */
  grant?: (manifest: PluginManifest, capability: Capability) => boolean;
  /** Overrides {@link SDK_VERSION}, for compatibility tests. */
  sdkVersion?: string;
}

/** Every capability the SDK defines; the type makes it complete. */
const KNOWN_CAPABILITIES: Record<Capability, true> = {
  audio: true,
  notebookImport: true,
  notebookExport: true,
  cloudAi: true,
  handwriting: true,
  search: true,
  pickers: true,
  assistance: true,
  commands: true,
  ui: true,
  storage: true,
  documentStorage: true,
  tools: true,
  document: true,
  ruler: true,
  nativeTools: true,
  selection: true,
  eraser: true,
  pen: true,
  shape: true,
  text: true,
  overlays: true,
  decorations: true,
  content: true,
  preferences: true,
  templates: true,
  calculator: true,
};

interface ViewBinder {
  bind: (view: ViewContext) => void | Promise<void>;
  /** Parent of this binder's per-view scopes. */
  scope: Scope;
  perView: Map<ViewHandle, Scope>;
}

interface StagedContribution {
  install: () => Disposable;
  cancelled: boolean;
  handle?: Disposable;
}

/** One activation of one plugin. Replaced, never reused, on reload. */
interface Activation {
  instance: FineNotesPlugin | null;
  scope: Scope;
  /** View bindings: disposed before the plugin's `deactivate` runs. */
  viewsScope: Scope;
  binders: Set<ViewBinder>;
  /** Non-null while `activate` runs. */
  staged: StagedContribution[] | null;
  /** First callback failure while activating; fails the activation. */
  failure: unknown;
  revoked: boolean;
  services: Map<Capability, unknown>;
  /** Contexts handed to host-started callbacks, one per open view. */
  viewContexts: Map<ViewHandle, { context: ViewContext; scope: Scope }>;
  viewLifetimes: Map<ViewHandle, Scope>;
}

interface PluginRecord {
  definition: PluginDefinition;
  state: PluginState;
  enabled: boolean;
  error?: unknown;
  activation: Activation | null;
}

interface HostView {
  id: ViewHandle;
  document: DocumentHandle;
  epoch: number;
}

export class PluginHost {
  private readonly settingsSessions = new Map<Disposable, ViewHandle>();
  /** Settings sessions are independent of a feature's enabled state. */
  async openSettings(id: PluginId, viewId?: ViewHandle) {
    const view = viewId === undefined ? undefined : this.views.get(viewId);
    const definition = this.records.get(id)?.definition;
    const provider = definition?.settings;
    if (
      this.closed ||
      !definition ||
      !provider ||
      (viewId !== undefined && !view) ||
      (provider.scope === "document" && !view)
    ) {
      throw new PluginHostError("Unsupported", id, "Settings are unavailable in this context");
    }
    let controls: readonly Control[] = [];
    let opening: Promise<void> | undefined;
    let signal: AbortSignal | undefined;
    const settingsHost = new PluginHost({
      ...this.options,
      isEnabled: () => true,
      definitions: [
        {
          manifest: {
            ...definition.manifest,
            dependencies: [],
            capabilities: [
              "storage",
              ...(definition.manifest.capabilities.includes("preferences")
                ? ["preferences" as const]
                : []),
              ...(view ? ["documentStorage" as const] : []),
            ],
          },
          create: () => ({
            activate: async (context) => {
              signal = context.resources.signal;
              const open = async (documentView?: ViewContext) => {
                controls = await provider.open({
                  ui: this.options.settingsUi,
                  resources: context.resources,
                  storage: context.service("storage"),
                  preferences: definition.manifest.capabilities.includes("preferences")
                    ? context.service("preferences")
                    : undefined,
                  document: documentView
                    ? { view: documentView, storage: context.service("documentStorage") }
                    : null,
                });
              };
              if (view)
                context.onView((documentView) => {
                  opening = open(documentView);
                  return opening;
                });
              else await open();
            },
          }),
        },
      ],
    });
    const lifetime = this.root.add({
      dispose: () => {
        this.settingsSessions.delete(lifetime);
        void settingsHost.dispose();
      },
    });
    if (view) this.settingsSessions.set(lifetime, view.id);
    if (view) settingsHost.openView(view.id, view.document);
    await settingsHost.start();
    try {
      await opening;
    } catch {
      lifetime.dispose();
      throw new PluginHostError("ProviderFailure", id, "Could not open plugin settings");
    }
    if (settingsHost.status(id)?.state !== "active") {
      lifetime.dispose();
      throw new PluginHostError("ProviderFailure", id, "Could not open plugin settings");
    }
    return {
      controls,
      signal: signal!,
      dispose: async () => {
        lifetime.dispose();
        await settingsHost.dispose();
      },
    };
  }
  private readonly records = new Map<PluginId, PluginRecord>();
  private readonly views = new Map<ViewHandle, HostView>();
  private readonly root = new Scope("finenotes");
  /** Active plugins, in activation order (deactivated in reverse). */
  private readonly activationOrder: PluginId[] = [];
  private queue: Promise<void> = Promise.resolve();
  private closed = false;

  constructor(private readonly options: PluginHostOptions) {
    const unique: PluginDefinition[] = [];
    for (const definition of options.definitions) {
      const manifest: unknown = definition?.manifest;
      if (
        !manifest ||
        typeof manifest !== "object" ||
        !("id" in manifest) ||
        typeof manifest.id !== "string"
      ) {
        this.report(
          "<invalid>",
          "catalogue",
          new PluginHostError("InvalidInput", "<invalid>", "The plugin manifest needs an id"),
        );
        continue;
      }
      const id = definition.manifest.id;
      if (unique.some((other) => other.manifest.id === id)) {
        this.report(
          id,
          "catalogue",
          new PluginHostError("DuplicateContribution", id, `Plugin "${id}" is listed twice`),
        );
        continue;
      }
      unique.push(definition);
    }
    const blocked = blockedPlugins(
      unique.map((definition) => definition.manifest),
      {
        sdkVersion: options.sdkVersion ?? SDK_VERSION,
        knownCapabilities: new Set(Object.keys(KNOWN_CAPABILITIES)),
        grant: options.grant ?? (() => true),
      },
    );
    for (const definition of unique) {
      const id = definition.manifest.id;
      const problem = blocked.get(id);
      if (problem) this.report(id, "catalogue", problem);
      this.records.set(id, {
        definition,
        state: problem ? "blocked" : "disabled",
        enabled: !problem && (options.isEnabled?.(id) ?? true),
        error: problem ?? undefined,
        activation: null,
      });
    }
  }

  // ------------------------------------------------------------ status

  status(id: PluginId): PluginStatus | null {
    const record = this.records.get(id);
    return record ? this.statusOf(record) : null;
  }

  statuses(): PluginStatus[] {
    return [...this.records.values()].map((record) => this.statusOf(record));
  }

  /** Live resources across all plugins, for leak tests and diagnostics. */
  liveResourceCount(): number {
    return this.root.liveCount();
  }

  /** Shareable snapshot. Error messages and objects can contain notebook paths or request details. */
  diagnostics() {
    return {
      sdkVersion: this.options.sdkVersion ?? SDK_VERSION,
      liveResourceCount: this.liveResourceCount(),
      plugins: this.statuses().map(({ id, name, state, version, api, capabilities, error }) => ({
        id,
        name,
        state,
        version,
        api,
        capabilities,
        ...(error === undefined
          ? {}
          : { errorCode: isPluginHostError(error) ? error.code : "UnexpectedError" }),
      })),
    };
  }

  // ------------------------------------------------------------ lifecycle

  /** Activate every enabled plugin, dependencies first. */
  start(): Promise<void> {
    return this.enqueue(async () => {
      for (const record of this.records.values()) {
        if (record.enabled) await this.activate(record);
      }
    });
  }

  /** Enable a plugin (and its required dependencies) and activate it. */
  enable(id: PluginId): Promise<void> {
    return this.enqueue(async () => {
      const record = this.records.get(id);
      if (!record || record.state === "blocked") return;
      record.enabled = true;
      if (!(await this.activate(record))) return;
      const restored: PluginId[] = [id];
      while (restored.length > 0) {
        const dependency = restored.shift()!;
        for (const candidate of this.records.values()) {
          if (
            candidate.enabled &&
            candidate.state === "failed" &&
            isPluginHostError(candidate.error, "DependencyUnavailable") &&
            requiredDependencies(candidate.definition.manifest).includes(dependency) &&
            (await this.activate(candidate))
          ) {
            restored.push(candidate.definition.manifest.id);
          }
        }
      }
    });
  }

  /** Deactivate a plugin, after the plugins that require it. */
  disable(id: PluginId): Promise<void> {
    return this.enqueue(async () => {
      const record = this.records.get(id);
      if (!record) return;
      record.enabled = false;
      await this.deactivate(record, "disabled");
    });
  }

  /**
   * Stop a plugin and start a fresh instance; plugins that required it and
   * were running are restarted afterwards.
   */
  reload(id: PluginId): Promise<void> {
    return this.enqueue(async () => {
      const record = this.records.get(id);
      if (!record || record.state === "blocked") return;
      const dependents = this.activeDependents(id);
      await this.deactivate(record, "disabled");
      record.enabled = true;
      await this.activate(record);
      for (const dependent of dependents) await this.activate(dependent);
    });
  }

  /** Stop everything, newest activation first. The host cannot be reused. */
  dispose(): Promise<void> {
    if (this.closed) return this.queue;
    this.closed = true;
    // Revoke callbacks at once, even though cleanup runs in turn.
    for (const record of this.records.values()) {
      if (record.activation) record.activation.revoked = true;
    }
    return this.enqueue(async () => {
      for (const id of [...this.activationOrder].reverse()) {
        const record = this.records.get(id);
        if (record) await this.deactivate(record, "disabled");
      }
      this.disposeReporting("finenotes", this.root);
    }, true);
  }

  // ------------------------------------------------------------ views

  /** A notebook view opened: bind every running plugin to it. */
  openView(id: ViewHandle, document: DocumentHandle): void {
    if (this.closed || this.views.has(id)) return;
    const view: HostView = { id, document, epoch: 0 };
    this.views.set(id, view);
    this.forEachBinder((record, activation, binder) =>
      this.bindView(record, activation, binder, view),
    );
  }

  /**
   * The view reloaded or now shows another notebook: release old bindings,
   * advance the epoch and bind again.
   */
  changeViewDocument(id: ViewHandle, document: DocumentHandle): void {
    for (const [session, view] of this.settingsSessions) if (view === id) session.dispose();
    const view = this.views.get(id);
    if (!view) return;
    this.releaseView(id);
    view.document = document;
    view.epoch += 1;
    this.forEachBinder((record, activation, binder) =>
      this.bindView(record, activation, binder, view),
    );
  }

  closeView(id: ViewHandle): void {
    for (const [session, view] of this.settingsSessions) if (view === id) session.dispose();
    if (!this.views.has(id)) return;
    this.releaseView(id);
    for (const record of this.records.values()) {
      const scopes = record.activation?.viewLifetimes;
      if (!scopes) continue;
      const scope = scopes.get(id);
      if (!scope) continue;
      scopes.delete(id);
      this.disposeReporting(record.definition.manifest.id, scope);
    }
    this.views.delete(id);
  }

  // ------------------------------------------------------------ internals

  private statusOf(record: PluginRecord): PluginStatus {
    const manifest = record.definition.manifest;
    const capabilities = Array.isArray(manifest.capabilities)
      ? manifest.capabilities.filter((value): value is Capability => typeof value === "string")
      : [];
    return {
      id: manifest.id,
      hasSettings: record.definition.settings !== undefined,
      settingsScope: record.definition.settings?.scope,
      name: typeof manifest.name === "string" ? manifest.name : manifest.id,
      state: record.state,
      version: typeof manifest.version === "string" ? manifest.version : "",
      api: typeof manifest.api === "string" ? manifest.api : "",
      capabilities,
      ...(typeof manifest.description === "string" ? { description: manifest.description } : {}),
      ...(typeof manifest.icon === "string" ? { icon: manifest.icon } : {}),
      ...(typeof manifest.author === "string" ? { author: manifest.author } : {}),
      ...(typeof manifest.category === "string" ? { category: manifest.category } : {}),
      ...(Array.isArray(manifest.dependencies) ? { dependencies: manifest.dependencies } : {}),
      ...(record.error === undefined ? {} : { error: record.error }),
    };
  }

  private enqueue(operation: () => Promise<void>, evenWhenClosed = false): Promise<void> {
    const run = async () => {
      if (this.closed && !evenWhenClosed) return;
      await operation();
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private report(pluginId: PluginId, phase: PluginPhase, error: unknown): void {
    try {
      this.options.report({ pluginId, phase, error });
    } catch {
      // Reporting must never break the lifecycle.
    }
  }

  private disposeReporting(pluginId: PluginId, scope: Scope): void {
    try {
      scope.dispose();
    } catch (error) {
      const errors = error instanceof CleanupError ? error.errors : [error];
      for (const each of errors) this.report(pluginId, "cleanup", each);
    }
  }

  /** Activate `record` after its required dependencies. True when it runs. */
  private async activate(record: PluginRecord): Promise<boolean> {
    if (record.state === "active") return true;
    if (record.state === "blocked" || !record.enabled) return false;
    const manifest = record.definition.manifest;
    const id = manifest.id;

    for (const dependency of manifest.dependencies ?? []) {
      const other = this.records.get(dependency.id);
      const running = other ? await this.activate(other) : false;
      if (!running && !dependency.optional) {
        record.state = "failed";
        record.error = new PluginHostError(
          "DependencyUnavailable",
          id,
          `Required plugin "${dependency.id}" is not running`,
        );
        this.report(id, "activate", record.error);
        return false;
      }
    }

    record.state = "activating";
    record.error = undefined;
    const activation = this.newActivation(record);
    record.activation = activation;
    let failed = false;
    let failure: unknown;
    try {
      activation.instance = record.definition.create();
      await activation.instance.activate(this.contextFor(record, activation));
      if (activation.failure !== undefined) {
        failed = true;
        failure = activation.failure;
      } else if (activation.revoked) {
        failed = true;
        failure = new PluginHostError("Cancelled", id, "The host stopped during activation");
      } else {
        const staged = activation.staged ?? [];
        activation.staged = null;
        for (const entry of staged) {
          if (!entry.cancelled) entry.handle = activation.scope.add(entry.install());
        }
      }
    } catch (error) {
      failed = true;
      failure = error;
    }
    if (failed) {
      activation.revoked = true;
      activation.staged = null;
      this.report(id, "activate", failure);
      this.disposeReporting(id, activation.scope);
      record.activation = null;
      record.state = "failed";
      record.error = failure;
      return false;
    }
    record.state = "active";
    this.activationOrder.push(id);
    return true;
  }

  private async deactivate(record: PluginRecord, finalState: "disabled" | "failed"): Promise<void> {
    const activation = record.activation;
    const id = record.definition.manifest.id;
    if (!activation) {
      if (record.state !== "blocked") record.state = finalState;
      return;
    }
    for (const dependent of this.activeDependents(id)) {
      await this.deactivate(dependent, "failed");
      dependent.error = new PluginHostError(
        "DependencyUnavailable",
        dependent.definition.manifest.id,
        `Required plugin "${id}" stopped`,
      );
    }
    record.state = "deactivating";
    activation.revoked = true;
    this.disposeReporting(id, activation.viewsScope);
    try {
      await activation.instance?.deactivate?.();
    } catch (error) {
      this.report(id, "deactivate", error);
    }
    this.disposeReporting(id, activation.scope);
    record.activation = null;
    record.state = finalState;
    const position = this.activationOrder.indexOf(id);
    if (position >= 0) this.activationOrder.splice(position, 1);
  }

  /** Running plugins with a required dependency on `id`. */
  private activeDependents(id: PluginId): PluginRecord[] {
    return [...this.records.values()].filter(
      (record) =>
        record.activation !== null && requiredDependencies(record.definition.manifest).includes(id),
    );
  }

  /** A callback failed: report it and stop the plugin (after activation, in turn). */
  private fail(record: PluginRecord, activation: Activation, phase: PluginPhase, error: unknown) {
    this.report(record.definition.manifest.id, phase, error);
    if (record.activation !== activation || activation.revoked) return;
    if (activation.staged) {
      activation.failure ??= error;
      return;
    }
    activation.revoked = true;
    record.error = error;
    void this.enqueue(async () => {
      if (record.activation === activation) await this.deactivate(record, "failed");
      record.error = error;
    });
  }

  private isLive(record: PluginRecord, activation: Activation): boolean {
    return record.activation === activation && !activation.revoked && !this.closed;
  }

  private newActivation(record: PluginRecord): Activation {
    const id = record.definition.manifest.id;
    const scope = this.root.child(id);
    return {
      instance: null,
      scope,
      viewsScope: scope.child(),
      binders: new Set(),
      staged: [],
      failure: undefined,
      revoked: false,
      services: new Map(),
      viewContexts: new Map(),
      viewLifetimes: new Map(),
    };
  }

  private sessionFor(record: PluginRecord, activation: Activation): PluginSession {
    return {
      pluginId: record.definition.manifest.id,
      resources: activation.scope.asResources(),
      contribute: (install) => this.contribute(record, activation, install),
      guard:
        (callback) =>
        (...args) =>
          this.runGuarded(record, activation, "callback", () => callback(...args)),
      isCurrent: (view) =>
        this.isLive(record, activation) && this.views.get(view.id)?.epoch === view.documentEpoch,
      viewResources: (view) => {
        if (
          !this.isLive(record, activation) ||
          this.views.get(view.id)?.epoch !== view.documentEpoch
        )
          throw new PluginHostError(
            "StaleContext",
            record.definition.manifest.id,
            "The view has moved on",
          );
        let scope = activation.viewLifetimes.get(view.id);
        if (!scope) {
          scope = activation.viewsScope.child();
          activation.viewLifetimes.set(view.id, scope);
        }
        return scope.asResources();
      },
      viewContext: (view) => this.viewContextFor(record, activation, view),
    };
  }

  private contextFor(record: PluginRecord, activation: Activation): PluginContext {
    const id = record.definition.manifest.id;
    return {
      id,
      resources: activation.scope.asResources(),
      service: <K extends Capability>(capability: K): ServiceMap[K] =>
        this.serviceFor(record, activation, capability),
      onView: (bind) =>
        this.contribute(record, activation, () => this.addViewBinder(record, activation, bind)),
    };
  }

  private serviceFor<K extends Capability>(
    record: PluginRecord,
    activation: Activation,
    capability: K,
  ): ServiceMap[K] {
    const manifest = record.definition.manifest;
    if (!this.isLive(record, activation)) {
      throw new PluginHostError("PermissionDenied", manifest.id, "The plugin is no longer running");
    }
    if (!manifest.capabilities.includes(capability)) {
      throw new PluginHostError(
        "PermissionDenied",
        manifest.id,
        `Capability "${capability}" is not declared in the manifest`,
      );
    }
    const cached = activation.services.get(capability);
    if (cached !== undefined) return cached as ServiceMap[K];
    const provide = this.options.services[capability];
    if (!provide) {
      throw new PluginHostError(
        "Unsupported",
        manifest.id,
        `This FolioWorks does not provide "${capability}"`,
      );
    }
    const service = provide(this.sessionFor(record, activation));
    activation.services.set(capability, service);
    return service;
  }

  private contribute(
    record: PluginRecord,
    activation: Activation,
    install: () => Disposable,
  ): Disposable {
    if (!this.isLive(record, activation)) {
      throw new PluginHostError(
        "StaleContext",
        record.definition.manifest.id,
        "The plugin is no longer running",
      );
    }
    if (activation.staged) {
      const entry: StagedContribution = { install, cancelled: false };
      activation.staged.push(entry);
      return {
        dispose: () => {
          entry.cancelled = true;
          entry.handle?.dispose();
        },
      };
    }
    return activation.scope.add(install());
  }

  private runGuarded<Result>(
    record: PluginRecord,
    activation: Activation,
    phase: PluginPhase,
    call: () => Result,
  ): Result | undefined {
    if (!this.isLive(record, activation)) return undefined;
    try {
      const result = call();
      if (
        result !== null &&
        (typeof result === "object" || typeof result === "function") &&
        typeof (result as { then?: unknown }).then === "function"
      ) {
        return Promise.resolve(result).catch((error: unknown) => {
          this.fail(record, activation, phase, error);
          return undefined;
        }) as Result;
      }
      return result;
    } catch (error) {
      this.fail(record, activation, phase, error);
      return undefined;
    }
  }

  private addViewBinder(
    record: PluginRecord,
    activation: Activation,
    bind: (view: ViewContext) => void | Promise<void>,
  ): Disposable {
    const binder: ViewBinder = { bind, scope: activation.viewsScope.child(), perView: new Map() };
    activation.binders.add(binder);
    for (const view of this.views.values()) this.bindView(record, activation, binder, view);
    return {
      dispose: () => {
        activation.binders.delete(binder);
        binder.perView.clear();
        binder.scope.dispose();
      },
    };
  }

  private bindView(
    record: PluginRecord,
    activation: Activation,
    binder: ViewBinder,
    view: HostView,
  ): void {
    if (!this.isLive(record, activation)) return;
    const scope = binder.scope.child();
    binder.perView.set(view.id, scope);
    const context: ViewContext = {
      id: view.id,
      document: view.document,
      documentEpoch: view.epoch,
      resources: scope.asResources(),
    };
    void this.runGuarded(record, activation, "view", () => binder.bind(context));
  }

  private viewContextFor(
    record: PluginRecord,
    activation: Activation,
    id: ViewHandle | null,
  ): ViewContext | null {
    const view = id === null ? undefined : this.views.get(id);
    if (!view || !this.isLive(record, activation)) return null;
    const known = activation.viewContexts.get(view.id);
    if (known && known.context.documentEpoch === view.epoch) return known.context;
    const scope = activation.viewsScope.child();
    const context: ViewContext = {
      id: view.id,
      document: view.document,
      documentEpoch: view.epoch,
      resources: scope.asResources(),
    };
    activation.viewContexts.set(view.id, { context, scope });
    return context;
  }

  private forEachBinder(
    visit: (record: PluginRecord, activation: Activation, binder: ViewBinder) => void,
  ): void {
    for (const record of this.records.values()) {
      const activation = record.activation;
      if (!activation || activation.staged) continue;
      for (const binder of [...activation.binders]) visit(record, activation, binder);
    }
  }

  private releaseView(id: ViewHandle): void {
    for (const record of this.records.values()) {
      const plain = record.activation?.viewContexts.get(id);
      if (plain) {
        record.activation?.viewContexts.delete(id);
        this.disposeReporting(record.definition.manifest.id, plain.scope);
      }
      for (const binder of record.activation?.binders ?? []) {
        const scope = binder.perView.get(id);
        if (!scope) continue;
        binder.perView.delete(id);
        this.disposeReporting(record.definition.manifest.id, scope);
      }
    }
  }
}
