/** Per-notebook plugin values. The note itself is never read or written here. */
import { PluginHostError } from "../sdk/errors";
import type {
  DocumentStorageService,
  DocumentValueStore,
  JsonValue,
  PluginId,
  ViewContext,
  ViewHandle,
} from "../sdk/types";
import type { PluginSession } from "./host";
import { checkJson } from "./storage";

interface HistoryStep {
  pluginId: string;
  key: string;
  before?: JsonValue;
  after?: JsonValue;
  revision: number;
}

interface Companion {
  format: 1;
  revision: number;
  plugins: Record<string, { schemaVersion: number; value: JsonValue }>;
  history?: { undo: HistoryStep[]; redo: HistoryStep[] };
}

export interface DocumentStoragePorts {
  notePath(view: ViewHandle): string | null;
  read(path: string): Promise<string | null>;
  write(path: string, text: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  copy(from: string, to: string): Promise<void>;
}

const KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const EMPTY = (): Companion => ({ format: 1, revision: 0, plugins: {} });

/** Null for a non-notebook path. Companion names remain visible to vault sync. */
export function companionPath(notePath: string): string | null {
  return /\.(?:notebook|page|practice)\.md$/i.test(notePath)
    ? notePath.replace(/\.md$/i, ".fnplugins.json")
    : null;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parse(text: string | null, pluginId: PluginId): Companion {
  if (text === null) return EMPTY();
  try {
    const raw: unknown = JSON.parse(text);
    if (
      !record(raw) ||
      raw.format !== 1 ||
      !Number.isSafeInteger(raw.revision) ||
      (raw.revision as number) < 0 ||
      !record(raw.plugins)
    )
      throw new Error("Invalid envelope");
    for (const value of Object.values(raw.plugins)) {
      if (
        !record(value) ||
        !Number.isSafeInteger(value.schemaVersion) ||
        (value.schemaVersion as number) < 1 ||
        !("value" in value)
      )
        throw new Error("Invalid plugin record");
    }
    if (raw.history !== undefined) {
      if (
        !record(raw.history) ||
        !Array.isArray(raw.history.undo) ||
        !Array.isArray(raw.history.redo)
      )
        throw new Error("Invalid history");
      const steps: unknown[] = [
        ...(raw.history.undo as unknown[]),
        ...(raw.history.redo as unknown[]),
      ];
      for (const step of steps) {
        if (
          !record(step) ||
          typeof step.pluginId !== "string" ||
          typeof step.key !== "string" ||
          !Number.isSafeInteger(step.revision) ||
          (step.revision as number) < 0
        )
          throw new Error("Invalid history step");
      }
    }
    return raw as unknown as Companion;
  } catch (error) {
    throw new PluginHostError(
      "StorageFailure",
      pluginId,
      `Companion file is unreadable: ${String(error)}`,
    );
  }
}

function savedValue(file: Companion, pluginId: PluginId, key: string): JsonValue | undefined {
  const item = file.plugins[pluginId];
  if (!item) return undefined;
  if (item.schemaVersion !== 1 || !record(item.value)) {
    throw new PluginHostError(
      "StorageFailure",
      pluginId,
      "Plugin record cannot be decoded; original data is retained",
    );
  }
  return (item.value as Record<string, JsonValue>)[key];
}

/** Serializes same-process edits; a vault sync conflict is reported by revision. */
export class DocumentStorageManager {
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly watchers = new Map<string, Set<(file: Companion) => void>>();

  constructor(private readonly ports: DocumentStoragePorts) {}

  private path(view: ViewContext, session: PluginSession): string {
    if (!session.isCurrent(view))
      throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
    const path = this.ports.notePath(view.id);
    const companion = path && companionPath(path);
    if (!companion)
      throw new PluginHostError("Unsupported", session.pluginId, "No notebook file in this view");
    return companion;
  }

  private async serial<T>(path: string, work: () => Promise<T>): Promise<T> {
    const prior = this.queues.get(path) ?? Promise.resolve();
    const next = prior.catch(() => undefined).then(work);
    this.queues.set(path, next);
    try {
      return await next;
    } finally {
      if (this.queues.get(path) === next) this.queues.delete(path);
    }
  }

  private publish(path: string, file: Companion): void {
    for (const watcher of [...(this.watchers.get(path) ?? [])]) {
      try {
        watcher(file);
      } catch {
        /* The committed value remains on disk. */
      }
    }
  }

  readonly provider = (session: PluginSession): DocumentStorageService => ({
    open: async <T extends JsonValue>(
      view: ViewContext,
      key: string,
      fallback: T,
      decode: (saved: JsonValue) => T,
    ): Promise<DocumentValueStore<T>> => {
      if (!KEY.test(key))
        throw new PluginHostError("InvalidInput", session.pluginId, "Invalid storage key");
      checkJson(session.pluginId, fallback);
      const path = this.path(view, session);
      const file = parse(await this.ports.read(path), session.pluginId);
      if (this.path(view, session) !== path)
        throw new PluginHostError(
          "StaleContext",
          session.pluginId,
          "The notebook moved while settings opened",
        );
      const saved = savedValue(file, session.pluginId, key);
      let value = fallback;
      if (saved !== undefined) {
        try {
          value = decode(saved);
          checkJson(session.pluginId, value);
        } catch {
          throw new PluginHostError(
            "StorageFailure",
            session.pluginId,
            `Saved value for ${key} cannot be decoded`,
          );
        }
      }
      let revision = file.revision;
      let hasOverride = saved !== undefined;
      let unreadable = false;
      const listeners = new Set<(value: T) => void>();
      const refresh = (updated: Companion): void => {
        try {
          const raw = savedValue(updated, session.pluginId, key);
          if (raw === undefined) {
            value = fallback;
            hasOverride = false;
          } else {
            value = decode(raw);
            checkJson(session.pluginId, value);
            hasOverride = true;
          }
          unreadable = false;
        } catch {
          unreadable = true;
        }
        revision = updated.revision;
        if (unreadable) return;
        for (const listener of [...listeners]) listener(value);
      };
      let watchers = this.watchers.get(path);
      if (!watchers) this.watchers.set(path, (watchers = new Set()));
      watchers.add(refresh);
      view.resources.add({
        dispose: () => {
          watchers.delete(refresh);
          if (watchers.size === 0) this.watchers.delete(path);
        },
      });
      const change = async (next: T | undefined, expectedRevision: number, undoable: boolean) => {
        const currentPath = this.path(view, session);
        if (unreadable)
          throw new PluginHostError(
            "StorageFailure",
            session.pluginId,
            "Saved value cannot be decoded",
          );
        if (next !== undefined) checkJson(session.pluginId, next);
        const result = await this.serial(currentPath, async () => {
          const current = parse(await this.ports.read(currentPath), session.pluginId);
          if (this.path(view, session) !== currentPath)
            throw new PluginHostError(
              "StaleContext",
              session.pluginId,
              "The notebook moved while settings saved",
            );
          if (current.revision !== expectedRevision)
            throw new PluginHostError(
              "Conflict",
              session.pluginId,
              "Companion revision changed; reload settings",
            );
          const before = savedValue(current, session.pluginId, key);
          const plugins = { ...current.plugins };
          const own = {
            ...(plugins[session.pluginId]?.value as Record<string, JsonValue> | undefined),
          };
          if (next === undefined) delete own[key];
          else own[key] = JSON.parse(JSON.stringify(next)) as JsonValue;
          plugins[session.pluginId] = { schemaVersion: 1, value: own };
          const updated: Companion = { ...current, revision: current.revision + 1, plugins };
          if (undoable) {
            const step: HistoryStep = {
              pluginId: session.pluginId,
              key,
              after: own[key],
              revision: updated.revision,
            };
            if (before !== undefined) step.before = before;
            updated.history = {
              undo: [...(current.history?.undo ?? []), step].slice(-100),
              redo: [],
            };
          }
          await this.ports.write(currentPath, JSON.stringify(updated));
          this.publish(currentPath, updated);
          return updated;
        });
        if (currentPath !== path) refresh(result);
      };
      return {
        get: () => value,
        get revision() {
          return revision;
        },
        get hasOverride() {
          return hasOverride;
        },
        update: (next, expected) => change(next, expected, false),
        setUndoable: (next, expected) => change(next, expected, true),
        clear: (expected) => change(undefined, expected, true),
        subscribe: (listener) => {
          const guarded = session.guard(listener);
          listeners.add(guarded);
          return view.resources.add({ dispose: () => listeners.delete(guarded) });
        },
      };
    },
    undo: (view) => this.replay(view, session, "undo"),
    redo: (view) => this.replay(view, session, "redo"),
  });

  private async replay(
    view: ViewContext,
    session: PluginSession,
    direction: "undo" | "redo",
  ): Promise<void> {
    const path = this.path(view, session);
    await this.serial(path, async () => {
      const current = parse(await this.ports.read(path), session.pluginId);
      const history = current.history;
      const source = history?.[direction] ?? [];
      const step = source.at(-1);
      if (!step) return;
      if (step.pluginId !== session.pluginId || step.revision !== current.revision) {
        throw new PluginHostError("Conflict", session.pluginId, "Companion history is stale");
      }
      const own = {
        ...(current.plugins[step.pluginId]?.value as Record<string, JsonValue> | undefined),
      };
      const next = direction === "undo" ? step.before : step.after;
      if (next === undefined) delete own[step.key];
      else own[step.key] = next;
      const updated: Companion = {
        ...current,
        revision: current.revision + 1,
        plugins: { ...current.plugins, [step.pluginId]: { schemaVersion: 1, value: own } },
      };
      const moved = { ...step, revision: updated.revision };
      updated.history =
        direction === "undo"
          ? { undo: source.slice(0, -1), redo: [...(history?.redo ?? []), moved] }
          : { undo: [...(history?.undo ?? []), moved], redo: source.slice(0, -1) };
      const nextStep = updated.history[direction].at(-1);
      if (nextStep) nextStep.revision = updated.revision;
      await this.ports.write(path, JSON.stringify(updated));
      this.publish(path, updated);
    });
  }

  async moveNotebook(fromNote: string, toNote: string): Promise<void> {
    const from = companionPath(fromNote);
    const to = companionPath(toNote);
    if (!from || !to || from === to) return;
    await this.serial(from, async () => {
      if ((await this.ports.read(from)) === null) return;
      if ((await this.ports.read(to)) !== null) throw new Error(`Companion already exists: ${to}`);
      await this.ports.move(from, to);
    });
  }

  async copyNotebook(fromNote: string, toNote: string): Promise<void> {
    const from = companionPath(fromNote);
    const to = companionPath(toNote);
    if (!from || !to) return;
    await this.serial(from, async () => {
      if ((await this.ports.read(from)) === null) return;
      if ((await this.ports.read(to)) !== null) throw new Error(`Companion already exists: ${to}`);
      await this.ports.copy(from, to);
    });
  }
}
