/**
 * The error every SDK call throws: a stable `code` plus the plugin it concerns.
 *
 * Pure: no DOM, no Obsidian.
 */

import type { ErrorCode, PluginId } from "./types";

export class PluginHostError extends Error {
  readonly code: ErrorCode;
  readonly pluginId: PluginId;

  constructor(code: ErrorCode, pluginId: PluginId, message: string) {
    super(message);
    this.name = "PluginHostError";
    this.code = code;
    this.pluginId = pluginId;
  }
}

/** Whether `error` is a {@link PluginHostError}, optionally with this code. */
export function isPluginHostError(error: unknown, code?: ErrorCode): error is PluginHostError {
  return error instanceof PluginHostError && (code === undefined || error.code === code);
}
