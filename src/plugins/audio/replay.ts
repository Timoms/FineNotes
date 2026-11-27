import {
  fadedAt,
  writingAt,
  writtenCount,
  type AudioReplayHandler,
  type ReplayStroke,
} from "../../sdk";

const FOLLOW_IDLE_MS = 3000;

export function replayHandler(): AudioReplayHandler {
  let replay: { key: string; strokes: readonly ReplayStroke[]; shown: number } | null = null;
  let page: string | null = null;
  let touchedAt = 0;
  return {
    time(ms, context) {
      if (!context.current || !context.enabled) return;
      const key = context.key();
      if (key === null) return;
      if (replay?.key !== key) replay = { key, strokes: context.timeline(), shown: -1 };
      if (replay.strokes.length === 0) return;
      const written = writtenCount(replay.strokes, ms);
      if (written === replay.shown) return;
      replay.shown = written;
      context.fade(fadedAt(replay.strokes, ms));
      const writing = writingAt(replay.strokes, ms);
      if (writing === null || writing === page) return;
      page = writing;
      if (performance.now() - touchedAt >= FOLLOW_IDLE_MS) context.follow(writing);
    },
    touch() {
      touchedAt = performance.now();
    },
    reset(closed) {
      replay = null;
      if (closed) page = null;
    },
  };
}
