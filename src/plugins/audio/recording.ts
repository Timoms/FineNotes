import type { AudioRecordingHandler, AudioRecordingStart } from "../../sdk";

async function startRecording(job: AudioRecordingStart): Promise<void> {
  try {
    await job.begin();
    if (job.current) job.accept();
    else await job.abandon();
  } catch (error) {
    job.failure(error);
  } finally {
    job.finish();
  }
}

export function recordingHandler(): AudioRecordingHandler {
  return {
    toggle(controls) {
      if (!controls.current) return;
      if (controls.recording) {
        controls.stop();
        return;
      }
      if (controls.busy) return;
      const job = controls.start();
      if (job) void startRecording(job);
    },
    async stop(job) {
      try {
        await job.stop();
        job.commit();
      } catch (error) {
        job.failure(error);
      } finally {
        job.finish();
      }
    },
    order(items) {
      return [...items].sort((a, b) => b.start - a.start).map((item) => item.index);
    },
    openTranscript(job) {
      if (job.current && job.available) job.open();
    },
    cancelTranscription(job) {
      if (job.current) job.cancel();
    },
    transcribeFromSidebar(job) {
      if (!job.current) return;
      if (!job.cloudAvailable) {
        job.start("device");
        return;
      }
      job.choose((destination) => {
        if (job.current) job.start(destination);
      });
    },
    remove(job) {
      if (!job.current || !job.allow() || !job.current) return;
      job.closePlayback();
      if (job.current && job.remove() && job.current) job.notice();
    },
    async discard(job) {
      let started = false;
      try {
        if (!job.current || !(await job.confirm()) || !job.current) return;
        started = job.begin();
        if (!started) return;
        await job.stop();
        await job.discard();
      } catch (error) {
        job.failure(error);
      } finally {
        if (started) job.finish();
      }
    },
  };
}
