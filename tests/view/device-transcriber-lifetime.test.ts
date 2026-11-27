import { expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { DeviceTranscriber } = await import("../../src/view/device-transcriber");

it("does not begin speech work if the view closes while checking the model", async () => {
  let finishCheck!: () => void;
  const checking = new Promise<void>((resolve) => {
    finishCheck = resolve;
  });
  const store = { check: () => checking, state: { kind: "ready" } };
  const read = vi.fn(async () => new ArrayBuffer(0));
  let active = true;
  const transcriber = new DeviceTranscriber({
    app: {},
    models: { register: () => store },
    speechSettings: () => ({ model: "whisper-tiny" }),
  } as never);
  const pending = transcriber.start({
    path: "test.m4a",
    durationMs: 1000,
    current: () => active,
    read,
    finish: async () => "transcript.md",
  });
  active = false;
  finishCheck();
  await pending;
  expect(read).not.toHaveBeenCalled();
  expect(transcriber.running).toBeNull();
});
