/**
 * Ink replay (2.5): while a recording plays, ink not yet written at that
 * moment is drawn pale and comes back to full colour when the playback
 * reaches it, as Notability replays a note. PURE.
 *
 * A stroke's moment is its pen-down (`strokeTime`); nothing stores when it
 * was lifted, so a stroke comes back whole. Only ink written while this
 * recording ran takes part: ink from before it, after it, or with no time
 * at all stays as it is.
 */

import type { Page, Recording } from "../model/document";
import { strokeTime } from "./recording";
import type { ReplayStroke } from "../sdk/audio-replay";
export type { ReplayStroke } from "../sdk/audio-replay";
export { writtenCount, fadedAt, writingAt } from "../sdk/audio-replay";

/** The strokes written while `recording` ran, in the order they were written. */
export function replayTimeline(pages: readonly Page[], recording: Recording): ReplayStroke[] {
  const out: ReplayStroke[] = [];
  for (const page of pages) {
    for (const stroke of page.strokes) {
      const time = strokeTime(page, stroke);
      if (time === null) continue;
      const at = time - recording.start;
      if (at < 0 || at > recording.duration) continue;
      out.push({ pageId: page.id, id: stroke.id, at });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Strokes in one set and not the other, both ways: what a step of playback changed. */
export function fadeChanges(before: ReadonlySet<string>, after: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  for (const id of before) if (!after.has(id)) out.add(id);
  for (const id of after) if (!before.has(id)) out.add(id);
  return out;
}
