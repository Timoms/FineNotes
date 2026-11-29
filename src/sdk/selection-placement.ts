import type { Point } from "./types";

/** The offset shared by duplicate and cascaded paste. */
export const PASTE_OFFSET = 24;
export const PASTE_MAX_STEPS = 40;

interface PasteBounds {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

export interface PastePlacementInput {
  readonly bounds: PasteBounds;
  readonly page: { readonly width: number; readonly height: number };
  readonly visible: PasteBounds | null;
  readonly at?: Point | null;
  /** Whether one of the copied elements would overlap its matching original. */
  taken(dx: number, dy: number): boolean;
  readonly step?: number;
}

export interface SelectionPasteJob extends PastePlacementInput {
  readonly current: boolean;
  /** Offer a placement once. The host validates and applies it after the handler returns. */
  place(dx: number, dy: number): boolean;
}

/** Keep the group's centre on the page, allowing its edges to overhang. */
export function clampPastePlacement(
  bounds: PasteBounds,
  page: PastePlacementInput["page"],
  dx: number,
  dy: number,
): { dx: number; dy: number } {
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const x = Math.min(Math.max(0, page.width), Math.max(0, cx + dx));
  const y = Math.min(Math.max(0, page.height), Math.max(0, cy + dy));
  return { dx: x - cx, dy: y - cy };
}

/** Prefer a press point, then the original visible spot, then the viewport centre. */
export function pastePlacement(input: PastePlacementInput): { dx: number; dy: number } {
  const { bounds, page, visible } = input;
  const step = input.step ?? PASTE_OFFSET;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  let base = { dx: 0, dy: 0 };
  if (input.at) {
    base = { dx: input.at.x - cx, dy: input.at.y - cy };
  } else if (
    visible &&
    !(cx >= visible.minX && cx <= visible.maxX && cy >= visible.minY && cy <= visible.maxY)
  ) {
    base = {
      dx: (visible.minX + visible.maxX) / 2 - cx,
      dy: (visible.minY + visible.maxY) / 2 - cy,
    };
  }
  for (let k = 0; ; k++) {
    const d = clampPastePlacement(bounds, page, base.dx + k * step, base.dy + k * step);
    if (k >= PASTE_MAX_STEPS || !input.taken(d.dx, d.dy)) return d;
  }
}
