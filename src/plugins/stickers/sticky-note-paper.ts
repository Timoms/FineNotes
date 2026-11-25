/**
 * The sticky-note papers the stickers plugin offers: colours and SVG art.
 * A placed note keeps its colour in the notebook (`image.sticky`); the
 * editing rules for notes stay in Core (src/model/sticky-notes.ts).
 *
 * Pure: no DOM, no Obsidian.
 */

/** Bundled sticky-note papers. Their handwriting is stored on the placed image. */
export const STICKY_NOTE_COLORS = ["#ffd95a", "#ff9fb4", "#8fe0bd", "#8fc8ff", "#c9a7ff"] as const;

export type StickyNoteType = "note" | "index-tab";

export function stickyNoteSvg(color: string, type: StickyNoteType = "note", opacity = 1): string {
  const paper = STICKY_NOTE_COLORS.includes(color as (typeof STICKY_NOTE_COLORS)[number])
    ? color
    : STICKY_NOTE_COLORS[0];
  const alpha = Math.max(0.1, Math.min(1, opacity));
  if (type === "index-tab")
    return `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">
  <defs>
    <filter id="s" x="-15%" y="-10%" width="135%" height="140%"><feDropShadow dx="2" dy="5" stdDeviation="4" flood-color="#000" flood-opacity=".18"/></filter>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#fff" stop-opacity=".68"/><stop offset="1" stop-color="#fff" stop-opacity=".38"/></linearGradient>
  </defs>
  <g opacity="${alpha}" filter="url(#s)"><rect x="10" y="8" width="160" height="164" rx="5" fill="url(#g)" stroke="#fff" stroke-opacity=".72"/>
  <path d="M10 8H170V54H10Z" fill="${paper}"/><path d="M10 54H170" stroke="#fff" stroke-opacity=".65"/></g>
</svg>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 180 180">
  <defs>
    <filter id="s" x="-20%" y="-15%" width="145%" height="150%"><feDropShadow dx="2" dy="7" stdDeviation="5" flood-color="#000" flood-opacity=".24"/></filter>
  </defs>
  <g opacity="${alpha}"><path d="M10 62H170V170H10Z" fill="${paper}" filter="url(#s)"/>
  <rect x="10" y="8" width="160" height="162" fill="${paper}"/></g>
</svg>`;
}

export function stickyNoteFileName(color: string, type: StickyNoteType = "note"): string {
  return `${type === "index-tab" ? "Index tab" : "Sticky note"} ${color.replace("#", "")}`;
}
