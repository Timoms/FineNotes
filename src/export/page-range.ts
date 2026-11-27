/**
 * Which pages an export takes, and what the file is called: the whole
 * notebook, the page being read, or a custom range typed as `1-3, 5, 8-`.
 *
 * PURE: no DOM, no Obsidian.
 */

import { sanitizeFileName, stripInkSuffix } from "../model/new-notebook";

export type { ExportScope } from "../sdk/export-selection";
export {
  allExportPages as allPages,
  toggleExportSelection as toggleSelection,
} from "../sdk/export-selection";

export { parsePageRange } from "../sdk/export-selection";
export type { RangeResult } from "../sdk/export-selection";

/**
 * The pages written back compactly, 1-based and in their order: `[0, 1, 2,
 * 4]` → `1-3, 5`, `[4, 2, 1, 0]` → `5, 3-1`. Parses back to the same list.
 * Used in the file name, the dialog's summary and its range field.
 */
export function formatPageRange(pages: readonly number[]): string {
  const list = [...new Set(pages)];
  const parts: string[] = [];
  let i = 0;
  while (i < list.length) {
    // A run of neighbours, forwards or backwards.
    const step = list[i + 1] === list[i] + 1 ? 1 : list[i + 1] === list[i] - 1 ? -1 : 0;
    let j = i;
    if (step !== 0) while (j + 1 < list.length && list[j + 1] === list[j] + step) j++;
    const a = list[i] + 1;
    const b = list[j] + 1;
    parts.push(a === b ? String(a) : `${a}-${b}`);
    i = j + 1;
  }
  return parts.join(", ");
}

/**
 * The export's file base name (no extension): `Biology` for the whole
 * notebook, `Biology (page 3)` for one page, `Biology (pages 1-3,5)` for a
 * range. The title is sanitised as a new notebook's is.
 */
export function exportBaseName(title: string, pages: readonly number[], total: number): string {
  const base = sanitizeFileName(stripInkSuffix(title)) || "Notebook";
  if (pages.length === total && total > 0) return base;
  const range = formatPageRange(pages).replace(/, /g, ",");
  const noun = pages.length === 1 ? "page" : "pages";
  // A long scattered selection would make an unwieldy name.
  const label = range.length <= 40 ? `${noun} ${range}` : `${pages.length} pages`;
  return `${base} (${label})`;
}
