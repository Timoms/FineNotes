export interface ReplayStroke {
  pageId: string;
  id: string;
  at: number;
}

/** Count strokes already written at a playback time. */
export function writtenCount(timeline: readonly ReplayStroke[], ms: number): number {
  let lo = 0;
  let hi = timeline.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (timeline[mid].at <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function fadedAt(timeline: readonly ReplayStroke[], ms: number): Set<string> {
  const out = new Set<string>();
  for (const stroke of timeline) if (stroke.at > ms) out.add(stroke.id);
  return out;
}

export function writingAt(timeline: readonly ReplayStroke[], ms: number): string | null {
  let page: string | null = null;
  for (const stroke of timeline) {
    if (stroke.at > ms) break;
    page = stroke.pageId;
  }
  return page;
}
