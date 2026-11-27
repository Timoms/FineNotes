import { expect, it, vi } from "vitest";
import type { Recording } from "../../src/model/document";
import type { AudioCloudJob, AudioDeviceJob, Resources } from "../../src/sdk";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { NoteAudio } = await import("../../src/view/note-audio");
const { transcribeCloud, transcribeDevice } = await import("../../src/plugins/audio");
const { playbackHandler } = await import("../../src/plugins/audio/playback");

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup() {
  const recording: Recording = { id: "r1", path: "audio.m4a", start: 1, duration: 2000 };
  const firstNote = { path: "first.notebook.md" };
  const secondNote = { path: "second.notebook.md" };
  const firstSurface = {
    document: { recordings: [recording], folders: { transcripts: "first" } },
    applyCommand: vi.fn(),
  };
  const secondSurface = {
    document: { recordings: [recording], folders: { transcripts: "second" } },
    applyCommand: vi.fn(),
  };
  let note = firstNote;
  let surface = firstSurface;
  const audioFile = {
    path: recording.path,
    extension: "m4a",
    basename: "audio",
    stat: { size: 4 },
  };
  const read = vi.fn(async () => new ArrayBuffer(4));
  const send = vi.fn(async () => "transcript");
  const speech = {
    subscribe: () => () => {},
    modelId: () => "whisper-tiny",
    start: vi.fn(async (_options: unknown) => {}),
  };
  const plugin = {
    speech,
    transcribeAudioFile: send,
    aiSetup: () => ({ vendor: "openai", baseUrl: "", imageVendor: "same", hasKey: () => true }),
    settings: {
      llmVendor: "openai",
      imagesFolder: "",
      recordingsFolder: "",
      transcriptsFolder: "",
      chatsFolder: "",
      exportsFolder: "",
    },
  };
  const app = {
    vault: {
      getFileByPath: (path: string) => (path === recording.path ? audioFile : null),
      readBinary: read,
    },
  };
  const controller = new NoteAudio({
    app,
    plugin,
    file: () => note,
    surface: () => surface,
    toolbar: () => null,
    isLocked: () => false,
  } as never);
  controller.registerCloudTranscriber(() => true, transcribeCloud);
  controller.registerDeviceTranscriber(() => true, transcribeDevice);
  const write = vi.fn(async () => "transcript.md");
  Object.assign(controller, { writeTranscript: write });
  const switchView = () => {
    note = secondNote;
    surface = secondSurface;
  };
  return {
    controller,
    recording,
    firstNote,
    firstSurface,
    secondSurface,
    read,
    send,
    speech,
    write,
    switchView,
  };
}

it("does not send audio when the view changes during file reading", async () => {
  const item = setup();
  const pending = deferred<ArrayBuffer>();
  item.read.mockReturnValueOnce(pending.promise);
  const task = item.controller.transcribe(item.recording);
  item.switchView();
  pending.resolve(new ArrayBuffer(4));
  await task;
  expect(item.send).not.toHaveBeenCalled();
  expect(item.write).not.toHaveBeenCalled();
});

it("keeps a paid result with its original note and never edits the replacement", async () => {
  const item = setup();
  const pending = deferred<string | null>();
  item.send.mockReturnValueOnce(pending.promise as Promise<string>);
  const task = item.controller.transcribe(item.recording);
  await vi.waitFor(() => expect(item.send).toHaveBeenCalledOnce());
  item.switchView();
  pending.resolve("transcript");
  await task;
  expect(item.write).toHaveBeenCalledWith(
    item.recording,
    expect.anything(),
    "transcript",
    item.firstNote,
    "first",
  );
  expect(item.firstSurface.applyCommand).not.toHaveBeenCalled();
  expect(item.secondSurface.applyCommand).not.toHaveBeenCalled();
});

it("keeps on-device results with the original note after switching views", async () => {
  const item = setup();
  await item.controller.transcribeOnDevice(item.recording);
  const options = item.speech.start.mock.calls[0][0] as {
    finish: (segments: never[], language: string) => Promise<string>;
  };
  item.switchView();
  await options.finish([], "en");
  expect(item.write).toHaveBeenCalledWith(
    item.recording,
    expect.anything(),
    expect.any(String),
    item.firstNote,
    "first",
    expect.any(String),
  );
  expect(item.secondSurface.applyCommand).not.toHaveBeenCalled();
});

it("does not attach a late result after the same view reloads its document", async () => {
  const item = setup();
  const pending = deferred<string>();
  item.send.mockReturnValueOnce(pending.promise);
  const task = item.controller.transcribe(item.recording);
  await vi.waitFor(() => expect(item.send).toHaveBeenCalledOnce());
  item.firstSurface.document = item.secondSurface.document;
  pending.resolve("transcript");
  await task;
  expect(item.write).toHaveBeenCalledWith(
    item.recording,
    expect.anything(),
    "transcript",
    item.firstNote,
    "first",
  );
  expect(item.firstSurface.applyCommand).not.toHaveBeenCalled();
});

it("requires the cloud job steps in order and saves at most once", async () => {
  const item = setup();
  let job!: AudioCloudJob;
  item.controller.registerCloudTranscriber(
    () => true,
    async (created) => {
      job = created;
    },
  );
  await item.controller.transcribe(item.recording);
  await expect(job.send()).rejects.toThrow("Invalid audio transcription state");
  expect(job.begin()).toBe(false);
  expect(await job.confirmRepeat()).toBe(true);
  expect(job.begin()).toBe(true);
  await job.read();
  expect(await job.send()).toBe(true);
  await job.save();
  await expect(job.save()).rejects.toThrow("Invalid audio transcription state");
  job.finish();
  expect(item.send).toHaveBeenCalledOnce();
  expect(item.write).toHaveBeenCalledOnce();
});

it("requires confirmation and starts a device job at most once", async () => {
  const item = setup();
  let job!: AudioDeviceJob;
  item.controller.registerDeviceTranscriber(
    () => true,
    async (created) => {
      job = created;
    },
  );
  await item.controller.transcribeOnDevice(item.recording);
  await job.start();
  expect(item.speech.start).not.toHaveBeenCalled();
  expect(await job.confirmRepeat()).toBe(true);
  await job.start();
  await job.start();
  expect(item.speech.start).toHaveBeenCalledOnce();
});

it("does not transcribe a recording removed after opening the picker", () => {
  const item = setup();
  const transcribe = vi.fn(async () => {});
  Object.assign(item.controller, { transcribe });
  const resources = {
    signal: new AbortController().signal,
    add: (resource: unknown) => resource,
  } as Resources;
  const menu = item.controller.transcriptionMenu(() => true, resources, false);
  expect(menu?.count).toBe(1);
  item.firstSurface.document.recordings = [];
  menu?.transcribe(0);
  expect(transcribe).not.toHaveBeenCalled();
});

it("closes playback and clears replay rendering when the plugin stops", () => {
  const item = setup();
  const destroy = vi.fn();
  const fade = vi.fn();
  const strokeTap = vi.fn();
  Object.assign(item.firstSurface, {
    setFadedStrokes: fade,
    setStrokeTapHandler: strokeTap,
    surfaceEl: { removeEventListener() {} },
  });
  Object.assign(item.controller, { player: { destroy } });
  const reset = vi.fn();
  const binding = item.controller.registerReplay(() => true, { time() {}, touch() {}, reset });
  binding.dispose();
  expect(destroy).toHaveBeenCalledOnce();
  expect(fade).toHaveBeenCalledWith(null);
  expect(strokeTap).toHaveBeenCalledWith(null);
  expect(reset).toHaveBeenCalledWith(true);
});

it("routes playback and tap-to-seek through the current plugin binding", () => {
  const item = setup();
  const player = { recording: item.recording, seek: vi.fn(), play: vi.fn(), hint: vi.fn() };
  let active = true;
  item.controller.registerPlayback(() => active, playbackHandler());
  Object.assign(item.controller, { player, load: () => player });
  const inside = item.controller as unknown as {
    play(recording: Recording, ms: number): void;
    onStrokeTap(page: { epoch: number }, stroke: { t0: number }): boolean;
  };
  inside.play(item.recording, 250);
  expect(player.seek).toHaveBeenLastCalledWith(250);
  expect(inside.onStrokeTap({ epoch: 1 }, { t0: 1000 })).toBe(true);
  expect(player.seek).toHaveBeenLastCalledWith(0);
  expect(player.play).toHaveBeenCalledTimes(2);
  active = false;
  expect(inside.onStrokeTap({ epoch: 1 }, { t0: 1000 })).toBe(false);
  expect(player.play).toHaveBeenCalledTimes(2);
});
