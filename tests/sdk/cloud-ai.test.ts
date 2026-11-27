import { expect, it, vi } from "vitest";
import { cloudAiProvider } from "../../src/plugin-host/cloud-ai";
import { PluginHost } from "../../src/plugin-host/host";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { cloudAiPlugin } from "../../src/plugins/cloud-ai";
import type {
  AskConversation,
  AskConversationFactory,
  AskSessionPorts,
  DocumentEvent,
  DocumentService,
  ImageAspect,
  TranscriptionJob,
} from "../../src/sdk";

it("debounces edits, checks consent again, and cancels on disable", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    let listener!: (event: DocumentEvent) => void;
    let enabled = true;
    const run = vi.fn(async () => null);
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [cloudAiPlugin()],
      services: {
        commands: commands.provider,
        document: () =>
          ({
            subscribe: (_view, callback) => {
              listener = callback;
              return { dispose() {} };
            },
          }) as DocumentService,
        cloudAi: cloudAiProvider({
          registerAsk: () => ({ dispose() {} }),
          imageAvailable: () => false,
          registerImageSource: () => ({ dispose() {} }),
          automaticEnabled: () => enabled,
          transcription: run,
          image: () => null,
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    const change: DocumentEvent = {
      version: 1,
      kind: "document.changed",
      revision: 1,
      pages: [],
      cause: "edit",
    };
    listener({ ...change, cause: "reload" });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).not.toHaveBeenCalled();
    listener(change);
    await vi.advanceTimersByTimeAsync(20_000);
    listener(change);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(run).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(run).toHaveBeenCalledOnce();
    listener(change);
    enabled = false;
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledOnce();
    enabled = true;
    listener(change);
    await host.disable("cloud-ai");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(run).toHaveBeenCalledOnce();
    await host.dispose();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});

it("revokes a running job when the view changes documents", async () => {
  let current!: () => boolean;
  let invoke!: () => Promise<void>;
  const host = new PluginHost({
    definitions: [
      {
        manifest: {
          id: "test",
          name: "Test",
          version: "1.0.0",
          api: "^0.1.0",
          capabilities: ["cloudAi"],
        },
        create: () => ({
          activate(context) {
            context.onView((view) => {
              invoke = () =>
                context
                  .service("cloudAi")
                  .transcription(view, true)
                  .then(() => {});
            });
          },
        }),
      },
    ],
    services: {
      cloudAi: cloudAiProvider({
        registerAsk: () => ({ dispose() {} }),
        imageAvailable: () => false,
        registerImageSource: () => ({ dispose() {} }),
        automaticEnabled: () => true,
        transcription: async (_view, _automatic, live) => {
          current = live;
          return null;
        },
        image: () => null,
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "one");
  await host.start();
  await invoke();
  expect(current()).toBe(true);
  host.changeViewDocument("view", "two");
  expect(current()).toBe(false);
  await host.dispose();
});

it("generates only after consent and discards results after disable", async () => {
  let submit!: (prompt: string, aspect: ImageAspect) => Promise<boolean>;
  let confirmResult = true;
  let finish!: (picture: { bytes: Uint8Array; mimeType: string }) => void;
  const pending = new Promise<{ bytes: Uint8Array; mimeType: string }>((resolve) => {
    finish = resolve;
  });
  const configure = vi.fn();
  const picture = { bytes: new Uint8Array([1]), mimeType: "image/png" };
  const request = vi.fn(() => pending).mockResolvedValueOnce(picture);
  const place = vi.fn(async () => {});
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [cloudAiPlugin()],
    services: {
      commands: commands.provider,
      document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
      cloudAi: cloudAiProvider({
        registerAsk: () => ({ dispose() {} }),
        imageAvailable: () => false,
        registerImageSource: () => ({ dispose() {} }),
        automaticEnabled: () => false,
        transcription: async () => null,
        image: (_view, current) => ({
          get current() {
            return current();
          },
          show: (generate) => {
            submit = generate;
          },
          configure,
          confirm: async () => confirmResult,
          generate: request,
          place,
        }),
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  commands.execute("cloud-ai/generate-image", "view");
  confirmResult = false;
  expect(await submit("diagram", "square")).toBe(false);
  expect(request).not.toHaveBeenCalled();
  confirmResult = true;
  expect(await submit("first", "portrait")).toBe(true);
  expect(place).toHaveBeenCalledExactlyOnceWith(picture, "first");
  const result = submit("diagram", "landscape");
  await Promise.resolve();
  expect(request).toHaveBeenLastCalledWith("diagram", "landscape");
  await host.disable("cloud-ai");
  finish(picture);
  expect(await result).toBe(false);
  expect(place).toHaveBeenCalledOnce();
  expect(configure).toHaveBeenCalledTimes(3);
  await host.dispose();
});

it("clears empty transcripts, skips unchanged pages and preserves completed pages on failure", async () => {
  const failure = new Error("offline");
  const clear = vi.fn();
  const finish = vi.fn();
  const failed = vi.fn();
  const read = vi.fn(async (index: number) => {
    if (index === 3) throw failure;
    return true;
  });
  const job: TranscriptionJob = {
    current: true,
    cancelled: false,
    pages: [
      { empty: true, recorded: true, unchanged: false },
      { empty: false, recorded: true, unchanged: true },
      { empty: false, recorded: false, unchanged: false },
      { empty: false, recorded: false, unchanged: false },
    ],
    clear,
    empty() {},
    begin: () => true,
    pageNumber: (index) => index + 1,
    progress() {},
    read,
    failure: failed,
    success() {},
    finish,
  };
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [cloudAiPlugin()],
    services: {
      commands: commands.provider,
      document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
      cloudAi: cloudAiProvider({
        registerAsk: () => ({ dispose() {} }),
        imageAvailable: () => false,
        registerImageSource: () => ({ dispose() {} }),
        automaticEnabled: () => false,
        transcription: async () => job,
        image: () => null,
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  commands.execute("cloud-ai/transcribe", "view");
  await vi.waitFor(() => expect(failed).toHaveBeenCalledOnce());
  expect(clear).toHaveBeenCalledExactlyOnceWith([0]);
  expect(read.mock.calls).toEqual([[2], [3]]);
  expect(failed).toHaveBeenCalledWith(4, failure, 1);
  expect(finish).toHaveBeenCalledOnce();
  await host.dispose();
});

it("owns each Ask conversation and revokes pending work on disable", async () => {
  let factory!: AskConversationFactory;
  let conversation!: AskConversation;
  let confirm!: (accepted: boolean) => void;
  const send = vi.fn(() => {
    throw new Error("unexpected request");
  });
  const deps: AskSessionPorts = {
    notebookPath: () => "test.notebook.md",
    confirm: () =>
      new Promise((resolve) => {
        confirm = resolve;
      }),
    preparePages: async () => ({ images: [], pageNumbers: [], totalPages: 1 }),
    startAsk: send,
    save: async () => "chat.md",
    unsave: async () => {},
    readFile: async () => null,
    now: () => new Date(),
  };
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [cloudAiPlugin()],
    services: {
      commands: commands.provider,
      document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
      cloudAi: cloudAiProvider({
        automaticEnabled: () => false,
        transcription: async () => null,
        image: () => null,
        imageAvailable: () => false,
        registerImageSource: () => ({ dispose() {} }),
        registerAsk: (_view, _current, create) => {
          factory = create;
          conversation = create(deps, { page: 1, totalPages: 1, save: false });
          return { dispose: () => conversation.dispose() };
        },
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  const pending = conversation.send("question");
  await host.disable("cloud-ai");
  confirm(true);
  await pending;
  expect(send).not.toHaveBeenCalled();
  expect(() => factory(deps, { page: 1, totalPages: 1, save: false })).toThrow("unavailable");
  await host.dispose();
});

it("owns the image menu contribution and removes it on disable", async () => {
  let available!: () => boolean;
  let run!: (view: string) => void;
  const dispose = vi.fn();
  const show = vi.fn();
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [cloudAiPlugin()],
    services: {
      commands: commands.provider,
      document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
      cloudAi: cloudAiProvider({
        automaticEnabled: () => false,
        transcription: async () => null,
        registerAsk: () => ({ dispose() {} }),
        imageAvailable: () => true,
        registerImageSource: (spec, isAvailable, invoke) => {
          expect(spec).toEqual({ label: "Generate with AI", icon: "sparkles", order: 50 });
          available = isAvailable;
          run = invoke;
          return { dispose };
        },
        image: (_view, current) => ({
          get current() {
            return current();
          },
          show,
          configure() {},
          confirm: async () => false,
          generate: async () => ({ bytes: new Uint8Array(), mimeType: "image/png" }),
          place: async () => {},
        }),
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  expect(available()).toBe(true);
  run("view");
  expect(show).toHaveBeenCalledOnce();
  await host.disable("cloud-ai");
  expect(dispose).toHaveBeenCalledOnce();
  expect(available()).toBe(false);
  run("view");
  expect(show).toHaveBeenCalledOnce();
  await host.dispose();
});
