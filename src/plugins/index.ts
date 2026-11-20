/**
 * The bundled plugin catalogue: every SDK plugin FineNotes ships, in
 * activation order. Explicit on purpose — nothing is scanned, downloaded or
 * loaded from the vault. Plugins here import FineNotes only through `src/sdk`.
 */

import type { PluginDefinition } from "../sdk";

export const BUNDLED_PLUGINS: readonly PluginDefinition[] = [];
