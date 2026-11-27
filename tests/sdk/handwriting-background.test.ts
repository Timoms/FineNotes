import { expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { handwritingProvider } from "../../src/plugin-host/handwriting";
import { PluginHost } from "../../src/plugin-host/host";
import { handwritingPlugin } from "../../src/plugins/handwriting";
import type { DocumentService } from "../../src/sdk";

it("runs the background job and ignores a result after the plugin stops", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    let finishRead!: () => void;
    const pending = new Promise<void>((resolve) => {
      finishRead = resolve;
    });
    const commit = vi.fn();
    const finish = vi.fn();
    const begin = vi.fn();
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [handwritingPlugin()],
      services: {
        commands: commands.provider,
        document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
        handwriting: handwritingProvider({
          background: (_view, active) => ({
            kind: "read",
            get current() {
              return active();
            },
            load: async () => {},
            begin,
            read: () => pending,
            fail() {},
            commit,
            wordCheck: () => null,
            finish,
          }),
          enabled: () => true,
          wordCheck: () => null,
          watchWordChecking: () => ({ dispose() {} }),
          watchWordCorrections: () => ({ dispose() {} }),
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
    await vi.advanceTimersByTimeAsync(2500);
    expect(begin).toHaveBeenCalledOnce();
    await host.disable("handwriting");
    finishRead();
    await Promise.resolve();
    await Promise.resolve();
    expect(commit).not.toHaveBeenCalled();
    expect(finish).toHaveBeenCalledOnce();
    await host.dispose();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
