import type {
  AudioCloudJob,
  AudioDeviceJob,
  AudioService,
  AudioTranscriptionMenu,
  AudioReplayHandler,
  AudioReplayContext,
  AudioPlaybackHandler,
  AudioPlaybackJob,
  AudioTapJob,
  AudioRecordingHandler,
  AudioRecordingControls,
  AudioRecordingStop,
  AudioRecordingDiscard,
  AudioRecordingRemove,
  AudioTranscriptionCancel,
  AudioSidebarTranscription,
  AudioTranscriptOpen,
  AudioRecordingListItem,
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
  registerPlayback(
    view: ViewHandle,
    current: () => boolean,
    playback: AudioPlaybackHandler,
  ): Disposable;
  registerRecording(
    view: ViewHandle,
    current: () => boolean,
    recording: AudioRecordingHandler,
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
    registerPlayback(view, playback) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const play = session.guard((job: AudioPlaybackJob, ms: number) => playback.play(job, ms));
      const tap = session.guard((job: AudioTapJob) => playback.tap(job));
      return view.resources.add(
        ports.registerPlayback(view.id, () => session.isCurrent(view), {
          play: (job, ms) => {
            play(job, ms);
          },
          tap: (job) => tap(job) === true,
        }),
      );
    },
    registerRecording(view, recording) {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const toggle = session.guard((controls: AudioRecordingControls) =>
        recording.toggle(controls),
      );
      const stop = session.guard((job: AudioRecordingStop) => recording.stop(job));
      const discard = session.guard((job: AudioRecordingDiscard) => recording.discard(job));
      const remove = session.guard((job: AudioRecordingRemove) => recording.remove(job));
      const cancelTranscription = session.guard((job: AudioTranscriptionCancel) =>
        recording.cancelTranscription(job),
      );
      const transcribeFromSidebar = session.guard((job: AudioSidebarTranscription) =>
        recording.transcribeFromSidebar(job),
      );
      const openTranscript = session.guard((job: AudioTranscriptOpen) =>
        recording.openTranscript(job),
      );
      const order = session.guard((items: readonly AudioRecordingListItem[]) =>
        recording.order(items),
      );
      return view.resources.add(
        ports.registerRecording(view.id, () => session.isCurrent(view), {
          toggle: (controls) => {
            toggle(controls);
          },
          stop: async (job) => {
            await stop(job);
          },
          discard: async (job) => {
            await discard(job);
          },
          remove: (job) => {
            remove(job);
          },
          cancelTranscription: (job) => {
            cancelTranscription(job);
          },
          transcribeFromSidebar: (job) => {
            transcribeFromSidebar(job);
          },
          openTranscript: (job) => {
            openTranscript(job);
          },
          order: (items) => order(items) ?? [],
        }),
      );
    },
  });
}
