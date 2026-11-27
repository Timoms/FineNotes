import { expect, it, vi } from "vitest";
import { recordingHandler } from "../../src/plugins/audio/recording";
import type { AudioRecordingControls, AudioRecordingStart } from "../../src/sdk";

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
