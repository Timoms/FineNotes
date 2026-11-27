import { expect, it, vi } from "vitest";
import { cloudAiProvider } from "../../src/plugin-host/cloud-ai";
import { PluginHost } from "../../src/plugin-host/host";
import { cloudAiPlugin } from "../../src/plugins/cloud-ai";
import type { DocumentEvent, DocumentService } from "../../src/sdk";

it("debounces edits, checks consent again, and cancels on disable", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    let listener!: (event: DocumentEvent) => void;
    let enabled = true;
    const run = vi.fn(async () => {});
    const host = new PluginHost({
      definitions: [cloudAiPlugin()],
      services: {
        document: () =>
          ({
            subscribe: (_view, callback) => {
              listener = callback;
              return { dispose() {} };
            },
          }) as DocumentService,
        cloudAi: cloudAiProvider({ automaticEnabled: () => enabled, transcribeAutomatically: run }),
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
