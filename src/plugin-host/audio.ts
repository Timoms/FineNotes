import type {
  AudioCloudJob,
  AudioDeviceJob,
  AudioService,
  AudioTranscriptionMenu,
  AudioReplayHandler,
  AudioReplayContext,
  Disposable,
  Resources,
  ViewHandle,
} from "../sdk";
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
  transcriptionMenu(
    view: ViewHandle,
    current: () => boolean,
    resources: Resources,
    device: boolean,
  ): AudioTranscriptionMenu | null;
  registerReplay(view: ViewHandle, current: () => boolean, replay: AudioReplayHandler): Disposable;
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
    transcriptionMenu(view, device) {
      if (!session.isCurrent(view) || typeof device !== "boolean") return null;
      return ports.transcriptionMenu(
        view.id,
        () => session.isCurrent(view),
        view.resources,
        device,
      );
    },
    registerReplay(view, replay) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const time = session.guard((ms: number, context: AudioReplayContext) =>
        replay.time(ms, context),
      );
      const touch = session.guard(() => replay.touch());
      const reset = session.guard((closed: boolean) => replay.reset(closed));
      return view.resources.add(
        ports.registerReplay(view.id, () => session.isCurrent(view), {
          time: (ms, context) => {
            time(ms, context);
          },
          touch: () => {
            touch();
          },
          reset: (closed) => {
            reset(closed);
          },
        }),
      );
    },
  });
}
