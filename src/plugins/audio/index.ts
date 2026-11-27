import type { AudioCloudJob, PluginDefinition } from "../../sdk";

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

export function audioPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "audio",
      name: "Audio",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["audio"],
    },
    create: () => ({
      activate(context) {
        const audio = context.service("audio");
        context.onView((view) => {
          audio.registerCloudTranscriber(view, transcribeCloud);
        });
      },
    }),
  };
}
