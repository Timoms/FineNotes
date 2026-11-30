import type { AudioCloudJob, AudioDeviceJob, PluginDefinition, ViewContext } from "../../sdk";
import { replayHandler } from "./replay";
import { playbackHandler } from "./playback";
import { recordingHandler } from "./recording";

export async function transcribeCloud(job: AudioCloudJob): Promise<void> {
  let started = false;
  try {
    if (!job.current || !(await job.confirmRepeat()) || !job.current) return;
    started = job.begin();
    if (!started) return;
    await job.read();
    if (!job.current || !(await job.send())) return;
    await job.save();
  } catch (error) {
    job.failure(error);
  } finally {
    if (started) job.finish();
  }
}

export async function transcribeDevice(job: AudioDeviceJob): Promise<void> {
  try {
    if (job.current && (await job.confirmRepeat()) && job.current) await job.start();
  } catch (error) {
    job.failure(error);
  }
}

export function audioPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "audio",
      name: "Audio",
      category: "Recognition and AI",
      icon: "audio-lines",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["audio", "commands"],
    },
    create: () => ({
      activate(context) {
        const audio = context.service("audio");
        const menu = (view: ViewContext, device: boolean): void => {
          const job = audio.transcriptionMenu(view, device);
          if (!job?.current) return;
          if (job.count === 0) job.empty();
          else if (job.count === 1) job.transcribe(0);
          else
            job.choose((index) => {
              if (job.current) job.transcribe(index);
            });
        };
        const commands = context.service("commands");
        commands.register({
          id: "audio/transcribe-cloud",
          label: "Transcribe a recording",
          available: (view) => view !== null,
          run: (view) => {
            if (view) menu(view, false);
          },
        });
        commands.register({
          id: "audio/transcribe-device",
          label: "Transcribe a recording on this device",
          available: (view) => view !== null,
          run: (view) => {
            if (view) menu(view, true);
          },
        });
        context.onView((view) => {
          audio.registerCloudTranscriber(view, transcribeCloud);
          audio.registerDeviceTranscriber(view, transcribeDevice);
          audio.registerReplay(view, replayHandler());
          audio.registerPlayback(view, playbackHandler());
          audio.registerRecording(view, recordingHandler());
        });
      },
    }),
  };
}
