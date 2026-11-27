import { expect, it, vi } from "vitest";
import { recordingHandler } from "../../src/plugins/audio/recording";
import type {
  AudioRecordingControls,
  AudioRecordingDiscard,
  AudioRecordingStart,
  AudioRecordingStop,
  AudioRecordingRemove,
} from "../../src/sdk";

it("starts synchronously in the tap and abandons a stale permission result", async () => {
  let active = true;
  let finishBegin!: () => void;
  const pending = new Promise<void>((resolve) => {
    finishBegin = resolve;
  });
  const begin = vi.fn(() => pending);
  const accept = vi.fn();
  const abandon = vi.fn(async () => {});
  const finish = vi.fn();
  const job: AudioRecordingStart = {
    get current() {
      return active;
    },
    begin,
    accept,
    abandon,
    failure() {},
    finish,
  };
  const controls: AudioRecordingControls = {
    get current() {
      return active;
    },
    recording: false,
    busy: false,
    stop() {},
    start: () => job,
  };
  recordingHandler().toggle(controls);
  expect(begin).toHaveBeenCalledOnce();
  active = false;
  finishBegin();
  await vi.waitFor(() => expect(finish).toHaveBeenCalledOnce());
  expect(accept).not.toHaveBeenCalled();
  expect(abandon).toHaveBeenCalledOnce();
});

it("stops an active recording and ignores busy or stale controls", () => {
  const stop = vi.fn();
  const start = vi.fn(() => null);
  const controls: AudioRecordingControls = {
    current: true,
    recording: true,
    busy: false,
    stop,
    start,
  };
  const handler = recordingHandler();
  handler.toggle(controls);
  handler.toggle({ ...controls, recording: false, busy: true });
  handler.toggle({ ...controls, current: false });
  expect(stop).toHaveBeenCalledOnce();
  expect(start).not.toHaveBeenCalled();
});

it("commits a stopped recording and always releases the job", async () => {
  const stop = vi.fn(async () => {});
  const commit = vi.fn();
  const finish = vi.fn();
  const job: AudioRecordingStop = { stop, commit, finish, failure() {} };
  await recordingHandler().stop(job);
  expect(stop).toHaveBeenCalledOnce();
  expect(commit).toHaveBeenCalledOnce();
  expect(finish).toHaveBeenCalledOnce();
});

it("does not discard if the view goes stale during confirmation", async () => {
  let active = true;
  let finishConfirm!: (confirmed: boolean) => void;
  const begin = vi.fn(() => true);
  const discard = vi.fn(async () => {});
  const job: AudioRecordingDiscard = {
    get current() {
      return active;
    },
    confirm: () =>
      new Promise((resolve) => {
        finishConfirm = resolve;
      }),
    begin,
    stop: async () => {},
    discard,
    failure() {},
    finish() {},
  };
  const pending = recordingHandler().discard(job);
  active = false;
  finishConfirm(true);
  await pending;
  expect(begin).not.toHaveBeenCalled();
  expect(discard).not.toHaveBeenCalled();
});

it("removes only after authorization and stops if the view expires", () => {
  const calls: string[] = [];
  let active = true;
  const job: AudioRecordingRemove = {
    get current() {
      return active;
    },
    allow: () => {
      calls.push("allow");
      return true;
    },
    closePlayback: () => {
      calls.push("close");
    },
    remove: () => {
      calls.push("remove");
      return true;
    },
    notice: () => calls.push("notice"),
  };
  recordingHandler().remove(job);
  expect(calls).toEqual(["allow", "close", "remove", "notice"]);
  calls.length = 0;
  recordingHandler().remove({ ...job, allow: () => false });
  expect(calls).toEqual([]);
  active = false;
  recordingHandler().remove(job);
  expect(calls).toEqual([]);
});

it("does not cancel transcription through a stale audio job", () => {
  const cancel = vi.fn();
  const handler = recordingHandler();
  handler.cancelTranscription({ current: true, cancel });
  handler.cancelTranscription({ current: false, cancel });
  expect(cancel).toHaveBeenCalledOnce();
});

it("opens transcripts only when available in a current view", () => {
  const open = vi.fn();
  const handler = recordingHandler();
  handler.openTranscript({ current: true, available: true, open });
  handler.openTranscript({ current: false, available: true, open });
  handler.openTranscript({ current: true, available: false, open });
  expect(open).toHaveBeenCalledOnce();
});

it("orders recordings newest first and preserves ties", () => {
  const items = [
    { index: 0, start: 3 },
    { index: 1, start: 8 },
    { index: 2, start: 8 },
  ];
  expect(recordingHandler().order(items)).toEqual([1, 2, 0]);
  expect(items.map((item) => item.index)).toEqual([0, 1, 2]);
});
