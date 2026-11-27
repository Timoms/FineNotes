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
  };
}
