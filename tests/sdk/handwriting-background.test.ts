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
            links: () => null,
            wordCheck: () => null,
            finish,
          }),
          enabled: () => true,
          wordCheck: () => null,
          registerSelectionReader: () => ({ dispose() {} }),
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

it("reads only bracketed lines for link suggestions and stops after disable", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    let complete!: () => void;
    const waiting = new Promise<void>((resolve) => {
      complete = resolve;
    });
    const read = vi.fn(() => waiting);
    const apply = vi.fn();
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [handwritingPlugin()],
      services: {
        commands: commands.provider,
        document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
        handwriting: handwritingProvider({
          background: (_view, current) => ({
            kind: "read",
            get current() {
              return current();
            },
            load: async () => {},
            begin() {},
            read: async () => {},
            fail() {},
            commit: async () => {},
            links: () => ({
              get current() {
                return current();
              },
              lines: [
                { text: "plain", greedy: "plain" },
                { text: "[[note", greedy: "note" },
              ],
              read,
              apply,
            }),
            wordCheck: () => null,
            finish() {},
          }),
          wordCheck: () => null,
          registerSelectionReader: () => ({ dispose() {} }),
          watchWordChecking: () => ({ dispose() {} }),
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
    await vi.advanceTimersByTimeAsync(2500);
    expect(read).toHaveBeenCalledExactlyOnceWith(1);
    await host.disable("handwriting");
    complete();
    await Promise.resolve();
    await Promise.resolve();
    expect(apply).not.toHaveBeenCalled();
    await host.dispose();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
