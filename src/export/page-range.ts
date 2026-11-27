/**
 * Which pages an export takes, and what the file is called: the whole
 * notebook, the page being read, or a custom range typed as `1-3, 5, 8-`.
 *
 * PURE: no DOM, no Obsidian.
 */

import { sanitizeFileName, stripInkSuffix } from "../model/new-notebook";
import { formatExportRange } from "../sdk/export-selection";

export type { ExportScope } from "../sdk/export-selection";
export {
  allExportPages as allPages,
  toggleExportSelection as toggleSelection,
} from "../sdk/export-selection";

export { parsePageRange } from "../sdk/export-selection";
export type { RangeResult } from "../sdk/export-selection";

export { formatExportRange as formatPageRange } from "../sdk/export-selection";

/**
 * The export's file base name (no extension): `Biology` for the whole
 * notebook, `Biology (page 3)` for one page, `Biology (pages 1-3,5)` for a
 * range. The title is sanitised as a new notebook's is.
 */
export function exportBaseName(title: string, pages: readonly number[], total: number): string {
  const base = sanitizeFileName(stripInkSuffix(title)) || "Notebook";
  if (pages.length === total && total > 0) return base;
  const range = formatExportRange(pages).replace(/, /g, ",");
  const noun = pages.length === 1 ? "page" : "pages";
  // A long scattered selection would make an unwieldy name.
  const label = range.length <= 40 ? `${noun} ${range}` : `${pages.length} pages`;
  return `${base} (${label})`;
}
