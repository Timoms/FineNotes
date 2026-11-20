/**
 * The bundled plugin catalogue: every SDK plugin FineNotes ships, in
 * activation order. Explicit on purpose — nothing is scanned, downloaded or
 * loaded from the vault. Plugins here import FineNotes only through `src/sdk`.
 *
 * Build-time data a plugin needs (the bundled changelog, say) is handed in
 * by the caller, so plugins never import core modules to get it.
 */

import type { PluginDefinition } from "../sdk";
import { changelogPlugin } from "./changelog";

export interface BundledData {
  /** Every released section of CHANGELOG.md, as markdown. */
  releaseNotes: () => string;
}

export function bundledPlugins(data: BundledData): readonly PluginDefinition[] {
  return [changelogPlugin(data.releaseNotes)];
}
