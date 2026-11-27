/** Page choices are zero-based and retain their export order. */
export type ExportScope = "all" | "current" | "custom";

export interface PdfSelection {
  readonly scope: ExportScope;
  readonly total: number;
  readonly current: number;
  readonly chosen: readonly number[];
}

export function allExportPages(total: number): number[] {
  return Array.from({ length: Math.max(0, total) }, (_, index) => index);
}

export function toggleExportSelection(
  selected: readonly number[],
  index: number,
  anchor: number | null,
  extend: boolean,
): number[] {
  const out = new Set(selected);
  if (extend && anchor !== null) {
    const step = anchor <= index ? 1 : -1;
    for (let i = anchor; i !== index + step; i += step) out.add(i);
  } else if (out.has(index)) {
    out.delete(index);
  } else {
    out.add(index);
  }
  return [...out];
}
