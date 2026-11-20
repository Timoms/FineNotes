/**
 * Plugin and contribution id rules.
 *
 * A plugin id is lowercase words joined by hyphens (`watermark`). A
 * contribution id is the plugin id, a slash and a local id of the same form
 * (`watermark/settings`), so two plugins can never claim the same id.
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "./errors";
import type { ContributionId, PluginId } from "./types";

const WORDS = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isPluginId(id: string): boolean {
  return WORDS.test(id);
}

/** Whether `id` is a well-formed contribution id belonging to `pluginId`. */
export function isContributionIdOf(pluginId: PluginId, id: string): boolean {
  const prefix = `${pluginId}/`;
  return id.startsWith(prefix) && WORDS.test(id.slice(prefix.length));
}

/** Throws `InvalidInput` unless `id` belongs to `pluginId`. */
export function checkContributionId(pluginId: PluginId, id: ContributionId): void {
  if (!isContributionIdOf(pluginId, id)) {
    throw new PluginHostError(
      "InvalidInput",
      pluginId,
      `"${id}" is not a contribution id of "${pluginId}"; use "${pluginId}/local-id"`,
    );
  }
}
