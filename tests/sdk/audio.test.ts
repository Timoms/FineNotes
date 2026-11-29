import { expect, it, vi } from "vitest";
import { audioProvider } from "../../src/plugin-host/audio";
import { PluginHost } from "../../src/plugin-host/host";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { audioPlugin, transcribeCloud } from "../../src/plugins/audio";
import type { AudioCloudJob, AudioDeviceJob, AudioRecordingHandler } from "../../src/sdk";

it("stops a pending cloud transcription before upload when the plugin stops", async () => {
  let run!: (job: AudioCloudJob) => Promise<void>;
  let active!: () => boolean;
  let finishRead!: () => void;
  const reading = new Promise<void>((resolve) => {
    finishRead = resolve;
  });
  const send = vi.fn(async () => true);
  const save = vi.fn(async () => {});
  const finish = vi.fn();
  const dispose = vi.fn();
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [audioPlugin()],
    services: {
      commands: commands.provider,
      audio: audioProvider({
        registerRecording: () => ({ dispose() {} }),
        registerPlayback: () => ({ dispose() {} }),
        registerReplay: () => ({ dispose() {} }),
        transcriptionMenu: () => null,
        registerDeviceTranscriber: () => ({ dispose() {} }),
        registerCloudTranscriber: (_view, current, callback) => {
          active = current;
          run = callback;
          return { dispose };
        },
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  const job: AudioCloudJob = {
    get current() {
      return active();
    },
    confirmRepeat: async () => true,
    begin: () => true,
    read: () => reading,
    send,
    save,
    failure() {},
    finish,
  };
  const pending = run(job);
  await Promise.resolve();
  await host.disable("audio");
  finishRead();
  await pending;
  expect(send).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  expect(finish).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  await host.dispose();
});

it("saves a completed in-flight result even if its view closes", async () => {
  let active = true;
  let finishSend!: (sent: boolean) => void;
  const sending = new Promise<boolean>((resolve) => {
    finishSend = resolve;
  });
  const send = vi.fn(() => sending);
  const save = vi.fn(async () => {});
  const finish = vi.fn();
  const job: AudioCloudJob = {
    get current() {
      return active;
    },
    confirmRepeat: async () => true,
    begin: () => true,
    read: async () => {},
    send,
    save,
    failure() {},
    finish,
  };
  const pending = transcribeCloud(job);
  await Promise.resolve();
  await Promise.resolve();
  expect(send).toHaveBeenCalledOnce();
  active = false;
  finishSend(true);
  await pending;
  expect(save).toHaveBeenCalledOnce();
  expect(finish).toHaveBeenCalledOnce();
});

it("reports a read failure and releases the transcription", async () => {
  const error = new Error("read failed");
  const failure = vi.fn();
  const finish = vi.fn();
  const job: AudioCloudJob = {
    current: true,
    confirmRepeat: async () => true,
    begin: () => true,
    read: async () => {
      throw error;
    },
    send: async () => true,
    save: async () => {},
    failure,
    finish,
  };
  await transcribeCloud(job);
  expect(failure).toHaveBeenCalledExactlyOnceWith(error);
  expect(finish).toHaveBeenCalledOnce();
});

it("does not start device transcription after a view closes during confirmation", async () => {
  let run!: (job: AudioDeviceJob) => Promise<void>;
  let active!: () => boolean;
  let confirm!: (accepted: boolean) => void;
  const start = vi.fn(async () => {});
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [audioPlugin()],
    services: {
      commands: commands.provider,
      audio: audioProvider({
        registerRecording: () => ({ dispose() {} }),
        registerPlayback: () => ({ dispose() {} }),
        registerReplay: () => ({ dispose() {} }),
        transcriptionMenu: () => null,
        registerCloudTranscriber: () => ({ dispose() {} }),
        registerDeviceTranscriber: (_view, current, callback) => {
          active = current;
          run = callback;
          return { dispose() {} };
        },
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  const job: AudioDeviceJob = {
    get current() {
      return active();
    },
    confirmRepeat: () =>
      new Promise((resolve) => {
        confirm = resolve;
      }),
    start,
    failure() {},
  };
  const pending = run(job);
  host.closeView("view");
  confirm(true);
  await pending;
  expect(start).not.toHaveBeenCalled();
  await host.dispose();
});

it("chooses zero, one or many recordings and ignores a stale picker", async () => {
  let recording!: AudioRecordingHandler;
  let count = 0;
  let picked!: (index: number) => void;
  const empty = vi.fn();
  const transcribe = vi.fn();
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [audioPlugin()],
    services: {
      commands: commands.provider,
      audio: audioProvider({
        registerRecording: (_view, _current, handler) => {
          recording = handler;
          return { dispose() {} };
        },
        registerPlayback: () => ({ dispose() {} }),
        registerReplay: () => ({ dispose() {} }),
        registerCloudTranscriber: () => ({ dispose() {} }),
        registerDeviceTranscriber: () => ({ dispose() {} }),
        transcriptionMenu: (_view, current, _resources, device) => ({
          get current() {
            return current();
          },
          count,
          empty,
          choose: (callback) => {
            picked = callback;
          },
          transcribe: (index) => transcribe(index, device),
        }),
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  commands.execute("audio/transcribe-cloud", "view");
  expect(empty).toHaveBeenCalledOnce();
  count = 1;
  commands.execute("audio/transcribe-device", "view");
  expect(transcribe).toHaveBeenLastCalledWith(0, true);
  count = 2;
  commands.execute("audio/transcribe-cloud", "view");
  picked(1);
  expect(transcribe).toHaveBeenLastCalledWith(1, false);
  await host.disable("audio");
  const allow = vi.fn(() => true);
  recording.remove({
    current: true,
    allow,
    closePlayback: vi.fn(),
    remove: vi.fn(() => true),
    notice: vi.fn(),
  });
  expect(allow).not.toHaveBeenCalled();
  const cancel = vi.fn();
  recording.cancelTranscription({ current: true, cancel });
  expect(cancel).not.toHaveBeenCalled();
  const start = vi.fn();
  recording.transcribeFromSidebar({ current: true, cloudAvailable: false, choose: vi.fn(), start });
  expect(start).not.toHaveBeenCalled();
  const open = vi.fn();
  recording.openTranscript({ current: true, available: true, open });
  expect(open).not.toHaveBeenCalled();
  expect(recording.order([{ index: 0, start: 1 }])).toEqual([]);
  picked(0);
  expect(transcribe).toHaveBeenCalledTimes(2);
  await host.dispose();
});
