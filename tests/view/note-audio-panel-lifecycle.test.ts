import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Recording } from "../../src/model/document";
import { recordingHandler } from "../../src/plugins/audio/recording";
import type { AudioTranscriptionDestination } from "../../src/sdk";
import type { RecordingsActions } from "../../src/view/audio-ui";

const panels = vi.hoisted(
  () =>
    [] as {
      actions: RecordingsActions;
      closeMenu: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }[],
);

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/audio-ui", () => ({
  RecordingsPanel: class {
    closeMenu = vi.fn();
    dispose = vi.fn();
    constructor(
      _parent: HTMLElement,
      readonly actions: RecordingsActions,
    ) {
      panels.push(this);
    }
    setRecording(): void {}
    render(): void {}
  },
}));

const { NoteAudio } = await import("../../src/view/note-audio");

const observers: { observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
const container = { parentElement: null } as unknown as HTMLElement;
const recording: Recording = { id: "r1", path: "audio.m4a", start: 1, duration: 2000 };

beforeEach(() => {
  observers.length = 0;
  panels.length = 0;
  class Observer {
    observe = vi.fn();
    disconnect = vi.fn();
    constructor() {
      observers.push(this);
    }
  }
  vi.stubGlobal("MutationObserver", Observer);
  vi.stubGlobal("window", { clearInterval: vi.fn() });
});

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const surface = {
    document: { recordings: [recording] },
    setStrokeTapHandler: vi.fn(),
    setFadedStrokes: vi.fn(),
    surfaceEl: { removeEventListener: vi.fn() },
  };
  const file = { path: "disposable.notebook.md" };
  const hasKey = vi.fn(() => false);
  const controller = new NoteAudio({
    app: { vault: { getFileByPath: () => null } },
    plugin: {
      speech: { subscribe: () => () => {}, running: null },
      aiSetup: () => ({ vendor: "openai", baseUrl: "", imageVendor: "same", hasKey }),
    },
    file: () => file,
    surface: () => surface,
  } as never);
  const device = vi.spyOn(controller, "transcribeOnDevice").mockResolvedValue(undefined);
  const cloud = vi.spyOn(controller, "transcribe").mockResolvedValue(undefined);
  const binding = controller.registerRecording(() => true, recordingHandler());
  controller.attachPanel(container);
  return { controller, binding, hasKey, device, cloud, surface };
}

it("releases obsolete panels and visibility observers on replacement and view close", () => {
  const { controller } = setup();
  controller.attachPanel(container);
  expect(panels[0].dispose).toHaveBeenCalledOnce();
  expect(observers[0].disconnect).toHaveBeenCalledOnce();
  controller.destroy();
  expect(panels[1].dispose).toHaveBeenCalledOnce();
  expect(observers[1].disconnect).toHaveBeenCalledOnce();
});

it("uses on-device transcription immediately unless cloud is available at the tap", () => {
  const { controller, hasKey, device, cloud } = setup();
  const choose = vi.fn();
  panels[0].actions.transcribe(recording, choose);
  expect(device).toHaveBeenCalledWith(recording);
  expect(choose).not.toHaveBeenCalled();

  hasKey.mockReturnValue(true);
  let select!: (destination: AudioTranscriptionDestination) => void;
  panels[0].actions.transcribe(recording, (callback) => (select = callback));
  expect(cloud).not.toHaveBeenCalled();
  select("cloud");
  select("device");
  expect(cloud).toHaveBeenCalledExactlyOnceWith(recording);
  expect(device).toHaveBeenCalledOnce();
  controller.destroy();
});

it.each(["document", "panel", "plugin", "view", "recording", "new choice"])(
  "ignores a previously opened menu after changing the %s",
  (change) => {
    const { controller, binding, hasKey, device, cloud, surface } = setup();
    hasKey.mockReturnValue(true);
    let select!: (destination: AudioTranscriptionDestination) => void;
    panels[0].actions.transcribe(recording, (callback) => (select = callback));
    if (change === "document") {
      surface.document = { recordings: [recording] };
      controller.documentReplaced();
      expect(panels[0].closeMenu).toHaveBeenCalledOnce();
    } else if (change === "panel") controller.attachPanel(container);
    else if (change === "plugin") {
      binding.dispose();
      expect(panels[0].closeMenu).toHaveBeenCalledOnce();
    } else if (change === "view") controller.destroy();
    else if (change === "recording") surface.document.recordings.length = 0;
    else panels[0].actions.transcribe(recording, vi.fn());
    select("cloud");
    select("device");
    expect(device).not.toHaveBeenCalled();
    expect(cloud).not.toHaveBeenCalled();
    if (change !== "view") controller.destroy();
  },
);
