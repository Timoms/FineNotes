import { expect, it, vi } from "vitest";
import { replayHandler } from "../../src/plugins/audio/replay";
import { audioPlugin } from "../../src/plugins/audio";
import { audioProvider } from "../../src/plugin-host/audio";
import { PluginHost } from "../../src/plugin-host/host";
import { CommandRegistry } from "../../src/plugin-host/commands";
import type { AudioReplayContext, AudioReplayHandler } from "../../src/sdk";

it("updates only on stroke changes and respects the page-follow idle time", () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(4000);
  try {
    const timeline = vi.fn(() => [
      { pageId: "p1", id: "s1", at: 1000 },
      { pageId: "p2", id: "s2", at: 2000 },
    ]);
    const fade = vi.fn();
    const follow = vi.fn();
    const context: AudioReplayContext = {
      current: true,
      enabled: true,
      key: () => "r",
      timeline,
      fade,
      follow,
    };
    const replay = replayHandler();
    replay.time(0, context);
    replay.time(500, context);
    expect(timeline).toHaveBeenCalledOnce();
    expect(fade).toHaveBeenCalledOnce();
    replay.time(1000, context);
    expect(follow).toHaveBeenLastCalledWith("p1");
    replay.touch();
    clock.mockReturnValue(5000);
    replay.time(2000, context);
    expect(follow).toHaveBeenCalledTimes(1);
    replay.reset(true);
    clock.mockReturnValue(8000);
    replay.time(2000, context);
    expect(follow).toHaveBeenLastCalledWith("p2");
    replay.time(2000, { ...context, current: false });
    expect(timeline).toHaveBeenCalledTimes(2);
  } finally {
    clock.mockRestore();
  }
});

it("withdraws replay callbacks when the audio plugin stops", async () => {
  let replay!: AudioReplayHandler;
  let active!: () => boolean;
  const dispose = vi.fn();
  const fade = vi.fn();
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [audioPlugin()],
    services: {
      commands: commands.provider,
      audio: audioProvider({
        registerRecording: () => ({ dispose() {} }),
        registerPlayback: () => ({ dispose() {} }),
        registerCloudTranscriber: () => ({ dispose() {} }),
        registerDeviceTranscriber: () => ({ dispose() {} }),
        transcriptionMenu: () => null,
        registerReplay: (_view, current, handler) => {
          active = current;
          replay = handler;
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
  const context: AudioReplayContext = {
    get current() {
      return active();
    },
    enabled: true,
    key: () => "r",
    timeline: () => [{ pageId: "p", id: "s", at: 10 }],
    fade,
    follow() {},
  };
  replay.time(0, context);
  expect(fade).toHaveBeenCalledOnce();
  await host.disable("audio");
  replay.time(10, context);
  expect(fade).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  await host.dispose();
});
