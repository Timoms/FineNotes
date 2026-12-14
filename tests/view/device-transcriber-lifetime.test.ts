import { expect, it, vi } from "vitest";
import { notices, resetFakes } from "./fake-obsidian";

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

it("reserves model preflight for one request at a time", async () => {
  resetFakes();
  let finishCheck!: () => void;
  const checking = new Promise<void>((resolve) => {
    finishCheck = resolve;
  });
  const check = vi.fn(() => checking);
  const store = { check, state: { kind: "ready" } };
  const read = vi.fn(async () => new ArrayBuffer(0));
  const transcriber = new DeviceTranscriber({
    app: {},
    models: { register: () => store },
    speechSettings: () => ({ model: "whisper-tiny" }),
  } as never);
  let active = true;
  const job = {
    path: "test.m4a",
    durationMs: 1000,
    current: () => active,
    read,
    finish: async () => "transcript.md",
  };
  const first = transcriber.start(job);
  const second = transcriber.start({ ...job, path: "another.m4a" });
  active = false;
  finishCheck();
  await Promise.all([first, second]);

  expect(check).toHaveBeenCalledTimes(1);
  expect(notices.map((notice) => notice.message)).toContain(
    "FolioWorks: a recording is already being transcribed on this device.",
  );
  expect(read).not.toHaveBeenCalled();
  await transcriber.start({ ...job, current: () => true, durationMs: 30 * 60 * 60 * 1000 });
  expect(notices.at(-1)?.message).toContain("longer than");
});

it.each(["release", "dispose"] as const)("invalidates pending preflight on %s", async (stop) => {
  let finishCheck!: () => void;
  const checking = new Promise<void>((resolve) => {
    finishCheck = resolve;
  });
  const store = { check: () => checking, state: { kind: "ready" } };
  const read = vi.fn(async () => new ArrayBuffer(0));
  const transcriber = new DeviceTranscriber({
    app: {},
    models: { register: () => store },
    speechSettings: () => ({ model: "whisper-tiny" }),
  } as never);
  const pending = transcriber.start({
    path: "test.m4a",
    durationMs: 1000,
    read,
    finish: async () => "transcript.md",
  });
  transcriber[stop]();
  finishCheck();
  await pending;

  expect(read).not.toHaveBeenCalled();
  expect(transcriber.running).toBeNull();
});
