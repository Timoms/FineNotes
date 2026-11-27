/** Page choices are zero-based and retain their export order. */
export type ExportScope = "all" | "current" | "custom";

export interface PdfSelection {
  readonly scope: ExportScope;
  readonly total: number;
  readonly current: number;
  readonly chosen: readonly number[];
}

/** Format zero-based page indices in their selected order. */
export function formatExportRange(pages: readonly number[]): string {
  const list = [...new Set(pages)];
  const parts: string[] = [];
  let i = 0;
  while (i < list.length) {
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

export type RangeResult = { ok: true; pages: number[] } | { ok: false; error: string };

/**
 * Parse a page range as a reader writes it: 1-based numbers and spans
 * separated by commas or spaces. `8-` runs to the last page, `-3` from the
 * first; en and em dashes count as hyphens, since iPadOS "smart
 * punctuation" turns a typed `-` into one. Returns 0-based indices in the
 * order written — that is the order they export in, so `5, 1-3` puts page
 * 5 first and `3-1` runs backwards — each page once, where first named.
 */
export function parsePageRange(input: string, total: number): RangeResult {
  // `1 – 3` is one span, not three parts.
  const text = input.trim().replace(/\s*[-–—]\s*/g, "-");
  if (!text) return { ok: false, error: "Type the pages to export, e.g. 1-3, 5" };
  // A Set keeps insertion order: the order the pages were written in.
  const picked = new Set<number>();
  for (const part of text.split(/[\s,;]+/)) {
    if (!part) continue;
    const span = /^(\d*)-(\d*)$/.exec(part);
    let from: number;
    let to: number;
    if (span) {
      if (!span[1] && !span[2]) return { ok: false, error: `"${part}" is not a page range` };
      from = span[1] ? Number(span[1]) : 1;
      to = span[2] ? Number(span[2]) : total;
    } else if (/^\d+$/.test(part)) {
      from = to = Number(part);
    } else {
      return { ok: false, error: `"${part}" is not a page number` };
    }
    if (Math.min(from, to) < 1) return { ok: false, error: "Pages are numbered from 1" };
    const last = Math.max(from, to);
    if (last > total) {
      const has = total === 1 ? "has 1 page" : `has ${total} pages`;
      return { ok: false, error: `There is no page ${last}: this notebook ${has}` };
    }
    const step = from <= to ? 1 : -1;
    for (let p = from; p !== to + step; p += step) picked.add(p - 1);
  }
  if (picked.size === 0) return { ok: false, error: "Type the pages to export, e.g. 1-3, 5" };
  return { ok: true, pages: [...picked] };
}
