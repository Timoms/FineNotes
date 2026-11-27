import { expect, it, vi } from "vitest";
import { playbackHandler } from "../../src/plugins/audio/playback";
import type { AudioPlaybackJob, AudioTapJob } from "../../src/sdk";

it("does not play while recording and otherwise loads before seeking", () => {
  const playback = playbackHandler();
  const blockedNotice = vi.fn();
  const load = vi.fn(() => true);
  const seek = vi.fn();
  const play = vi.fn();
  const job: AudioPlaybackJob = { current: true, blocked: true, blockedNotice, load, seek, play };
  playback.play(job, 500);
  expect(blockedNotice).toHaveBeenCalledOnce();
  expect(load).not.toHaveBeenCalled();
  playback.play({ ...job, blocked: false }, 500);
  expect(load).toHaveBeenCalledOnce();
  expect(seek).toHaveBeenCalledExactlyOnceWith(500);
  expect(play).toHaveBeenCalledOnce();
});

it("seeks matching ink and leaves untimed or unmatched ink alone", () => {
  const playback = playbackHandler();
  const hint = vi.fn();
  const seek = vi.fn();
  const play = vi.fn();
  const find = vi.fn(() => ({ index: 1, offset: 9000, duration: 20000 }));
  const load = vi.fn(() => true);
  const job: AudioTapJob = {
    current: true,
    timestamp: null,
    many: true,
    find,
    load,
    target: (offset) => offset - 5000,
    seek,
    play,
    hint,
  };
  expect(playback.tap(job)).toBe(false);
  expect(hint).toHaveBeenLastCalledWith("untimed");
  expect(playback.tap({ ...job, timestamp: 1, find: () => null })).toBe(false);
  expect(hint).toHaveBeenLastCalledWith("outside-many");
  expect(playback.tap({ ...job, timestamp: 1 })).toBe(true);
  expect(load).toHaveBeenCalledExactlyOnceWith(1);
  expect(seek).toHaveBeenCalledExactlyOnceWith(4000);
  expect(play).toHaveBeenCalledOnce();
  expect(hint).toHaveBeenLastCalledWith("playing", 4000);
  expect(playback.tap({ ...job, current: false, timestamp: 1 })).toBe(false);
});
