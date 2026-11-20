/**
 * The `storage` capability: small JSON values a plugin keeps between
 * sessions, one namespace per plugin.
 *
 * The host decides where they live (FineNotes saves them in its own
 * settings, under the plugin's id). Values are checked to be plain JSON and
 * small before they are written, so a plugin can never put something into
 * the settings file that would not survive a save and a reload.
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "../sdk/errors";
import type { JsonValue, PluginId, StorageService, ValueStore } from "../sdk/types";
import type { PluginSession } from "./host";

/** Where the values are kept. `write` resolves once the value is saved. */
export interface StoragePorts {
  read(pluginId: PluginId, key: string): JsonValue | undefined;
  write(pluginId: PluginId, key: string, value: JsonValue): Promise<void>;
}

const KEY = /^[a-z0-9][a-z0-9._-]{0,63}$/;
/** The largest value, as JSON text, one key can hold. */
export const MAX_VALUE_BYTES = 64 * 1024;
const MAX_DEPTH = 32;

/** The `storage` capability provider, for the plugin host. */
export function storageProvider(ports: StoragePorts): (session: PluginSession) => StorageService {
  return (session) => ({
    // Async, so a bad key or fallback rejects (it never throws).
    open: async <T extends JsonValue>(
      key: string,
      fallback: T,
      decode: (saved: JsonValue) => T,
    ) => {
      if (!KEY.test(key)) {
        throw new PluginHostError(
          "InvalidInput",
          session.pluginId,
          `Storage key "${key}" must be lowercase letters, digits, ".", "_" or "-"`,
        );
      }
      checkJson(session.pluginId, fallback);
      return openStore(ports, session, key, fallback, decode);
    },
  });
}

function openStore<T extends JsonValue>(
  ports: StoragePorts,
  session: PluginSession,
  key: string,
  fallback: T,
  decode: (saved: JsonValue) => T,
): ValueStore<T> {
  const pluginId = session.pluginId;
  const saved = ports.read(pluginId, key);
  let value = fallback;
  // A saved value the plugin cannot read is left alone, never overwritten:
  // a newer version of the plugin may have written it.
  let unreadable = false;
  if (saved !== undefined) {
    try {
      value = decode(saved);
      checkJson(pluginId, value);
    } catch {
      value = fallback;
      unreadable = true;
    }
  }
  const listeners = new Set<(value: T) => void>();

  return {
    get: () => value,
    set: async (next) => {
      if (session.resources.signal.aborted) {
        throw new PluginHostError("StaleContext", pluginId, "The plugin has stopped");
      }
      if (unreadable) {
        throw new PluginHostError(
          "InvalidInput",
          pluginId,
          `The saved "${key}" could not be read; it is kept as it was`,
        );
      }
      checkJson(pluginId, next);
      value = next;
      // A copy: later changes to the plugin's object must not leak into the settings.
      await ports.write(pluginId, key, JSON.parse(JSON.stringify(next)) as JsonValue);
      for (const listener of [...listeners]) listener(next);
    },
    subscribe: (listener) => {
      const guarded = session.guard(listener);
      listeners.add(guarded);
      return session.resources.add({ dispose: () => listeners.delete(guarded) });
    },
  };
}

/** Throws `InvalidInput` unless `value` is plain, finite JSON within the size limit. */
export function checkJson(pluginId: PluginId, value: unknown): void {
  const problem = jsonProblem(value, 0, new Set());
  if (problem) throw new PluginHostError("InvalidInput", pluginId, `Not storable: ${problem}`);
  if (JSON.stringify(value).length > MAX_VALUE_BYTES) {
    throw new PluginHostError(
      "InvalidInput",
      pluginId,
      `Not storable: larger than ${MAX_VALUE_BYTES} characters of JSON`,
    );
  }
}

function jsonProblem(value: unknown, depth: number, seen: Set<object>): string | null {
  if (depth > MAX_DEPTH) return "nested too deeply";
  if (value === null || typeof value === "string" || typeof value === "boolean") return null;
  if (typeof value === "number") return Number.isFinite(value) ? null : "a non-finite number";
  if (typeof value !== "object") return `a ${typeof value}`;
  if (seen.has(value)) return "a cycle";
  seen.add(value);
  const prototype = Object.getPrototypeOf(value) as unknown;
  const items = Array.isArray(value)
    ? (value as unknown[])
    : prototype === Object.prototype || prototype === null
      ? Object.values(value)
      : null;
  if (!items) return "an object that is not plain";
  for (const item of items) {
    const problem = jsonProblem(item, depth + 1, seen);
    if (problem) return problem;
  }
  seen.delete(value);
  return null;
}

/**
 * Saved plugin data as read from the settings file: a record per plugin id,
 * copied so the defaults are never shared. Anything else is dropped.
 */
export function pluginDataOf(saved: unknown): Record<string, Record<string, JsonValue>> {
  const out: Record<string, Record<string, JsonValue>> = {};
  if (!isRecord(saved)) return out;
  for (const [pluginId, values] of Object.entries(saved)) {
    if (isRecord(values)) out[pluginId] = { ...(values as Record<string, JsonValue>) };
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
