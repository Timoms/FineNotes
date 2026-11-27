import type { AudioPlaybackHandler } from "../../sdk";

export function playbackHandler(): AudioPlaybackHandler {
  return {
    play(job, fromMs) {
      if (!job.current) return;
      if (job.blocked) {
        job.blockedNotice();
        return;
      }
      if (!job.load() || !job.current) return;
      job.seek(fromMs);
      job.play();
    },
    tap(job) {
      if (!job.current) return false;
      if (job.timestamp === null) {
        job.hint("untimed");
        return false;
      }
      const hit = job.find();
      if (!hit) {
        job.hint(job.many ? "outside-many" : "outside");
        return false;
      }
      if (!job.load(hit.index) || !job.current) return true;
      const target = job.target(hit.offset, hit.duration);
      job.seek(target);
      job.play();
      job.hint("playing", target);
      return true;
    },
  };
}
