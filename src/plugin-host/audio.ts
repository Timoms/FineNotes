import type { AudioCloudJob, AudioDeviceJob, AudioService, Disposable, ViewHandle } from "../sdk";
import type { PluginSession } from "./host";

export interface AudioPorts {
  registerCloudTranscriber(
    view: ViewHandle,
    current: () => boolean,
    run: (job: AudioCloudJob) => Promise<void>,
  ): Disposable;
  registerDeviceTranscriber(
    view: ViewHandle,
    current: () => boolean,
    run: (job: AudioDeviceJob) => Promise<void>,
  ): Disposable;
}

export function audioProvider(ports: AudioPorts): (session: PluginSession) => AudioService {
  return (session) => ({
    registerCloudTranscriber(view, run) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const guarded = session.guard(run);
      return view.resources.add(
        ports.registerCloudTranscriber(
          view.id,
          () => session.isCurrent(view),
          async (job) => {
            await guarded(job);
          },
        ),
      );
    },
    registerDeviceTranscriber(view, run) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const guarded = session.guard(run);
      return view.resources.add(
        ports.registerDeviceTranscriber(
          view.id,
          () => session.isCurrent(view),
          async (job) => {
            await guarded(job);
          },
        ),
      );
    },
  });
}
