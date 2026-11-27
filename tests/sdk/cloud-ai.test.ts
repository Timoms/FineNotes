import { expect, it, vi } from "vitest";
import { cloudAiProvider } from "../../src/plugin-host/cloud-ai";
import { PluginHost } from "../../src/plugin-host/host";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { cloudAiPlugin } from "../../src/plugins/cloud-ai";
import type { DocumentEvent, DocumentService, ImageAspect } from "../../src/sdk";

it("debounces edits, checks consent again, and cancels on disable", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    let listener!: (event: DocumentEvent) => void;
    let enabled = true;
    const run = vi.fn(async () => {});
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
          automaticEnabled: () => enabled,
          transcribeAutomatically: run,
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
              invoke = () => context.service("cloudAi").transcribeAutomatically(view);
            });
          },
        }),
      },
    ],
    services: {
      cloudAi: cloudAiProvider({
        automaticEnabled: () => true,
        transcribeAutomatically: async (_view, live) => {
          current = live;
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
        automaticEnabled: () => false,
        transcribeAutomatically: async () => {},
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
