import { expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/audio-ui", () => ({
  RecordingsPanel: class {
    setRecording(): void {}
    render(): void {}
  },
}));

const { NoteAudio } = await import("../../src/view/note-audio");

it("disconnects the previous panel observer on replacement and view close", () => {
  const observers: { observe: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] =
    [];
  class Observer {
    observe = vi.fn();
    disconnect = vi.fn();
    constructor() {
      observers.push(this);
    }
  }
  vi.stubGlobal("MutationObserver", Observer);
  vi.stubGlobal("window", { clearInterval: vi.fn() });
  try {
    const controller = new NoteAudio({
      app: { vault: { getFileByPath: () => null } },
      plugin: {
        speech: { subscribe: () => () => {}, running: null },
        aiSetup: () => ({
          vendor: "openai",
          baseUrl: "",
          imageVendor: "same",
          hasKey: () => false,
        }),
      },
      surface: () => null,
    } as never);
    const container = { parentElement: null } as unknown as HTMLElement;
    controller.attachPanel(container);
    controller.attachPanel(container);
    expect(observers[0].disconnect).toHaveBeenCalledOnce();
    controller.destroy();
    expect(observers[1].disconnect).toHaveBeenCalledOnce();
  } finally {
    vi.unstubAllGlobals();
  }
});
