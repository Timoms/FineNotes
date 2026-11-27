import { expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { handwritingProvider } from "../../src/plugin-host/handwriting";
import { PluginHost } from "../../src/plugin-host/host";
import { handwritingPlugin } from "../../src/plugins/handwriting";
import type { DocumentService } from "../../src/sdk";

it("runs word checking in order and releases its listener on disable", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    const calls: string[] = [];
    const dispose = vi.fn();
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [handwritingPlugin()],
      services: {
        commands: commands.provider,
        document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
        handwriting: handwritingProvider({
          background: () => null,
          wordCheck: (_view, current) => ({
            kind: "check",
            get current() {
              return current();
            },
            read: async () => {
              calls.push("read");
            },
            classify: async () => {
              calls.push("classify");
            },
            apply: () => {
              calls.push("apply");
            },
            suggest: async () => {
              calls.push("suggest");
            },
            finish: () => {
              calls.push("finish");
            },
          }),
          registerSelectionReader: () => ({ dispose() {} }),
          watchWordChecking: () => ({ dispose }),
          watchWordCorrections: () => ({ dispose() {} }),
          enabled: () => true,
          revision: () => 1,
          page: () => null,
          model: async () => ({ name: "x", layers: 1, hidden: 1, lmContexts: 0, simd: false }),
          readingDialog: () => ({ current: true, status() {}, show() {}, dispose() {} }),
          practice: () => ({ setCount: 1, writtenSets: [] }),
          createPractice: async () => {},
          createSymbolPractice: async () => {},
          learn: async () => {},
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    await vi.advanceTimersByTimeAsync(1500);
    expect(calls).toEqual(["read", "classify", "apply", "suggest", "finish"]);
    await host.disable("handwriting");
    expect(dispose).toHaveBeenCalledOnce();
    await host.dispose();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
