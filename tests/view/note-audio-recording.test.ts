import { afterEach, beforeEach, expect, it, vi } from "vitest";

const recorder = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));
vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/audio-recorder", () => ({
  AudioRecorder: class {
    keepsScreenOn = false;
    onInterrupted = null;
    start(...args: unknown[]) {
      return recorder.start(...args);
    }
    stop() {
      return recorder.stop();
    }
  },
}));
const { NoteAudio } = await import("../../src/view/note-audio");
const { recordingHandler } = await import("../../src/plugins/audio/recording");

function setup() {
  const note = { path: "test.notebook.md" };
  const original = { recordings: [] as unknown[] };
  const replacement = { recordings: [] as unknown[] };
  const surface = {
    document: original,
    applyCommand: vi.fn(),
    setStrokeTapHandler() {},
    setFadedStrokes() {},
    surfaceEl: { removeEventListener() {} },
  };
  const toolbar = { setRecording: vi.fn() };
  const plugin = {
    speech: { subscribe: () => () => {} },
    settings: {
      imagesFolder: "",
      recordingsFolder: "",
      transcriptsFolder: "",
      chatsFolder: "",
      exportsFolder: "",
    },
  };
  const audio = new NoteAudio({
    app: {},
    plugin,
    file: () => note,
    surface: () => surface,
    toolbar: () => toolbar,
    isLocked: () => false,
  } as never);
  Object.assign(audio, { showPill() {}, explainLimit() {} });
  const binding = audio.registerRecording(() => true, recordingHandler());
  return { audio, binding, surface, toolbar, replacement };
}

beforeEach(() => {
  vi.stubGlobal("window", globalThis);
  recorder.start.mockReset();
  recorder.stop.mockReset();
  recorder.stop.mockResolvedValue({ saved: { path: "audio.m4a", start: 1, duration: 1000 } });
});
afterEach(() => vi.unstubAllGlobals());

it("stops a fake recorder if the document changes while permission is pending", async () => {
  let finish!: () => void;
  recorder.start.mockReturnValue(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  const item = setup();
  item.audio.toggleRecording();
  expect(recorder.start).toHaveBeenCalledOnce();
  item.surface.document = item.replacement;
  finish();
  await vi.waitFor(() => expect(recorder.stop).toHaveBeenCalledOnce());
  expect(item.toolbar.setRecording).not.toHaveBeenCalledWith(true);
  expect(item.surface.applyCommand).not.toHaveBeenCalled();
});

it("saves but does not attach a stopped recording to a replacement document", async () => {
  recorder.start.mockResolvedValue(undefined);
  const item = setup();
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  item.surface.document = item.replacement;
  item.binding.dispose();
  await vi.waitFor(() => expect(recorder.stop).toHaveBeenCalledOnce());
  await Promise.resolve();
  expect(item.surface.applyCommand).not.toHaveBeenCalled();
});

it("attaches a fake recording when the original notebook remains open", async () => {
  recorder.start.mockResolvedValue(undefined);
  const item = setup();
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.surface.applyCommand).toHaveBeenCalledOnce());
  expect(recorder.stop).toHaveBeenCalledOnce();
});
