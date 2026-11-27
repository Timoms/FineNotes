import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { History } from "../../src/model/history";
import type {
  AudioRecordingRemove,
  AudioTranscriptionCancel,
  AudioTranscriptOpen,
} from "../../src/sdk";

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

function setup(isLocked = () => false) {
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
    speech: { subscribe: () => () => {}, cancel: vi.fn() },
    settings: {
      imagesFolder: "",
      recordingsFolder: "",
      transcriptsFolder: "",
      chatsFolder: "",
      exportsFolder: "",
    },
  };
  const trash = vi.fn(async () => {});
  const app = {
    workspace: { openLinkText: vi.fn() },
    vault: { getFileByPath: (path: string) => (path === "audio.m4a" ? { path } : null) },
    fileManager: { trashFile: trash },
  };
  const audio = new NoteAudio({
    app,
    plugin,
    file: () => note,
    surface: () => surface,
    toolbar: () => toolbar,
    isLocked,
  } as never);
  Object.assign(audio, { showPill() {}, explainLimit() {} });
  const binding = audio.registerRecording(() => true, recordingHandler());
  return { audio, binding, surface, toolbar, replacement, trash, plugin, app };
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

it("flushes and attaches a fake recording when its plugin stops", async () => {
  recorder.start.mockResolvedValue(undefined);
  const item = setup();
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  item.binding.dispose();
  await vi.waitFor(() => expect(item.surface.applyCommand).toHaveBeenCalledOnce());
  expect(recorder.stop).toHaveBeenCalledOnce();
});

it("falls back to the host flush if the plugin does not stop the recorder", async () => {
  recorder.start.mockResolvedValue(undefined);
  const item = setup();
  item.audio.registerRecording(() => true, { ...recordingHandler(), stop: async () => {} });
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.surface.applyCommand).toHaveBeenCalledOnce());
  expect(recorder.stop).toHaveBeenCalledOnce();
});

it("finishes the host flush if the plugin returns before the recorder stops", async () => {
  recorder.start.mockResolvedValue(undefined);
  let finish!: (value: unknown) => void;
  recorder.stop.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const item = setup();
  item.audio.registerRecording(() => true, {
    ...recordingHandler(),
    stop: async (job) => {
      void job.stop();
    },
  });
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(recorder.stop).toHaveBeenCalledOnce());
  finish({ saved: { path: "audio.m4a", start: 1, duration: 1000 } });
  await vi.waitFor(() => expect(item.surface.applyCommand).toHaveBeenCalledOnce());
});

it("discards only the fake recording after the user's discard action", async () => {
  recorder.start.mockResolvedValue(undefined);
  const item = setup();
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  await (item.audio as unknown as { discardRecording(): Promise<void> }).discardRecording();
  expect(recorder.stop).toHaveBeenCalledOnce();
  expect(item.trash).toHaveBeenCalledExactlyOnceWith({ path: "audio.m4a" });
  expect(item.surface.applyCommand).not.toHaveBeenCalled();
});

it("keeps the fake recording if the plugin stops while discard is finishing", async () => {
  recorder.start.mockResolvedValue(undefined);
  let finish!: (value: unknown) => void;
  recorder.stop.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const item = setup();
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  const pending = (
    item.audio as unknown as { discardRecording(): Promise<void> }
  ).discardRecording();
  await vi.waitFor(() => expect(recorder.stop).toHaveBeenCalledOnce());
  item.binding.dispose();
  finish({ saved: { path: "audio.m4a", start: 1, duration: 1000 } });
  await pending;
  expect(item.trash).not.toHaveBeenCalled();
  expect(item.surface.applyCommand).not.toHaveBeenCalled();
});

it("saves instead of deleting if a plugin abandons an in-progress discard", async () => {
  recorder.start.mockResolvedValue(undefined);
  const item = setup();
  item.audio.registerRecording(() => true, {
    ...recordingHandler(),
    discard: async (job) => {
      if (await job.confirm()) job.begin();
    },
  });
  item.audio.toggleRecording();
  await vi.waitFor(() => expect(item.toolbar.setRecording).toHaveBeenCalledWith(true));
  await (item.audio as unknown as { discardRecording(): Promise<void> }).discardRecording();
  expect(recorder.stop).toHaveBeenCalledOnce();
  expect(item.trash).not.toHaveBeenCalled();
});

it("removes a recording from the disposable document with undo and preserves the file", () => {
  const item = setup();
  const saved = { id: "a1", path: "audio.m4a", start: 1, duration: 1000 };
  item.surface.document.recordings.push(saved);
  const history = new History();
  item.surface.applyCommand.mockImplementation((command) =>
    history.push(item.surface.document as never, command),
  );
  const closePlayer = vi.fn();
  Object.assign(item.audio, { player: { recording: saved }, closePlayer });
  (item.audio as unknown as { remove(recording: typeof saved): void }).remove(saved);
  expect(closePlayer).toHaveBeenCalledOnce();
  expect(item.surface.document.recordings ?? []).toEqual([]);
  history.undo(item.surface.document as never);
  expect(item.surface.document.recordings).toEqual([saved]);
  history.redo(item.surface.document as never);
  expect(item.surface.document.recordings ?? []).toEqual([]);
  expect(item.trash).not.toHaveBeenCalled();
});

it("rejects locked, removed, disabled and retained recording removal actions", () => {
  const saved = { id: "a1", path: "audio.m4a", start: 1, duration: 1000 };
  const locked = setup(() => true);
  locked.surface.document.recordings.push(saved);
  (locked.audio as unknown as { remove(recording: typeof saved): void }).remove(saved);
  expect(locked.surface.applyCommand).not.toHaveBeenCalled();
  const item = setup();
  item.surface.document.recordings.push(saved);
  let retained!: AudioRecordingRemove;
  item.audio.registerRecording(() => true, {
    ...recordingHandler(),
    remove: (job) => {
      retained = job;
    },
  });
  (item.audio as unknown as { remove(recording: typeof saved): void }).remove(saved);
  expect(retained.current).toBe(false);
  expect(retained.allow()).toBe(false);
  retained.closePlayback();
  expect(retained.remove()).toBe(false);
  retained.notice();
  item.surface.document.recordings.length = 0;
  const binding = item.audio.registerRecording(() => true, recordingHandler());
  (item.audio as unknown as { remove(recording: typeof saved): void }).remove(saved);
  item.surface.document.recordings.push(saved);
  binding.dispose();
  (item.audio as unknown as { remove(recording: typeof saved): void }).remove(saved);
  expect(item.surface.applyCommand).not.toHaveBeenCalled();
  expect(item.trash).not.toHaveBeenCalled();
});

it("cancels device transcription only while its audio binding is current", () => {
  const item = setup();
  item.audio.cancelDeviceTranscription();
  expect(item.plugin.speech.cancel).toHaveBeenCalledOnce();
  item.binding.dispose();
  item.audio.cancelDeviceTranscription();
  expect(item.plugin.speech.cancel).toHaveBeenCalledOnce();
});

it("expires retained device-transcription cancellation jobs", () => {
  const item = setup();
  let retained!: AudioTranscriptionCancel;
  item.audio.registerRecording(() => true, {
    ...recordingHandler(),
    cancelTranscription: (job) => {
      retained = job;
    },
  });
  item.audio.cancelDeviceTranscription();
  expect(retained.current).toBe(false);
  retained.cancel();
  expect(item.plugin.speech.cancel).not.toHaveBeenCalled();
});

it("opens only a transcript still linked to the current recording", () => {
  const item = setup();
  const saved = {
    id: "a1",
    path: "audio.m4a",
    start: 1,
    duration: 1000,
    transcript: "transcript.md",
  };
  item.surface.document.recordings.push(saved);
  const open = (
    item.audio as unknown as { openTranscript(recording: typeof saved): void }
  ).openTranscript.bind(item.audio);
  open(saved);
  expect(item.app.workspace.openLinkText).toHaveBeenCalledExactlyOnceWith(
    "transcript.md",
    "test.notebook.md",
    true,
  );
  item.surface.document.recordings.length = 0;
  open(saved);
  item.surface.document.recordings.push(saved);
  item.binding.dispose();
  open(saved);
  expect(item.app.workspace.openLinkText).toHaveBeenCalledOnce();
});

it("expires retained transcript-open jobs", () => {
  const item = setup();
  const saved = {
    id: "a1",
    path: "audio.m4a",
    start: 1,
    duration: 1000,
    transcript: "transcript.md",
  };
  item.surface.document.recordings.push(saved);
  let retained!: AudioTranscriptOpen;
  item.audio.registerRecording(() => true, {
    ...recordingHandler(),
    openTranscript: (job) => {
      retained = job;
    },
  });
  (item.audio as unknown as { openTranscript(recording: typeof saved): void }).openTranscript(
    saved,
  );
  expect(retained.current).toBe(false);
  retained.open();
  expect(item.app.workspace.openLinkText).not.toHaveBeenCalled();
});

it("orders the audio sidebar through the plugin and rejects invalid orders", () => {
  const item = setup();
  const first = { id: "a1", path: "one.m4a", start: 1, duration: 1 };
  const second = { id: "a2", path: "two.m4a", start: 2, duration: 1 };
  item.surface.document.recordings.push(first, second);
  const entries = () =>
    (item.audio as unknown as { entries(): { recording: typeof first }[] }).entries();
  expect(entries().map((entry) => entry.recording.id)).toEqual(["a2", "a1"]);
  item.audio.registerRecording(() => true, { ...recordingHandler(), order: () => [1, 1] });
  expect(entries().map((entry) => entry.recording.id)).toEqual(["a1", "a2"]);
  const sparseOrder = new Array<number>(2);
  sparseOrder[0] = 1;
  item.audio.registerRecording(() => true, {
    ...recordingHandler(),
    order: () => sparseOrder,
  });
  expect(entries().map((entry) => entry.recording.id)).toEqual(["a1", "a2"]);
});

it("refreshes an open sidebar when the audio plugin starts or stops", () => {
  const item = setup();
  const render = vi.fn();
  Object.assign(item.audio, {
    panel: { render },
    entries: () => [],
    transcribeState: () => ({ enabled: true, reason: "" }),
  });
  const binding = item.audio.registerRecording(() => true, recordingHandler());
  expect(render).toHaveBeenCalledOnce();
  binding.dispose();
  binding.dispose();
  expect(render).toHaveBeenCalledTimes(2);
});
