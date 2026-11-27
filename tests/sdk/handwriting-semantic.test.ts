import { expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { handwritingProvider } from "../../src/plugin-host/handwriting";
import { PluginHost } from "../../src/plugin-host/host";
import { handwritingPlugin } from "../../src/plugins/handwriting";
import type {
  DocumentService,
  SemanticSelection,
  SemanticReading,
  SemanticEdits,
  SemanticSpelling,
} from "../../src/sdk";

it("uses cached semantic readings, falls back to ink and discards stale results", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    let reader!: (selection: SemanticSelection) => Promise<SemanticReading | undefined>;
    let active!: () => boolean;
    let record!: (edits: SemanticEdits) => void;
    const disposed = vi.fn();
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [handwritingPlugin()],
      services: {
        commands: commands.provider,
        document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
        handwriting: handwritingProvider({
          background: () => null,
          wordCheck: () => null,
          watchWordChecking: () => ({ dispose() {} }),
          watchWordCorrections: () => ({ dispose() {} }),
          registerSelectionReader: (_view, current, callback, recordEdits) => {
            active = current;
            reader = callback;
            record = recordEdits;
            return { dispose: disposed };
          },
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
    const cached = { text: "cached", fixes: [], words: [] };
    const read = vi.fn(async () => "ink");
    const selection: SemanticSelection = {
      get current() {
        return active();
      },
      enabled: true,
      cached: () => ({ text: cached.text, words: cached.words, spelling: null }),
      read,
    };
    expect(await reader(selection)).toEqual(cached);
    expect(read).not.toHaveBeenCalled();
    const word = { text: "wrod", strokeIds: ["one"] };
    const suggestion = { words: ["word"], margin: 0.5 };
    const retry = vi.fn();
    const spelling: SemanticSpelling = {
      get current() {
        return active();
      },
      threshold: 1,
      flagged: async () => [word],
      cached: () => undefined,
      suggest: async () => [suggestion],
      retry,
      fix: (item, result) => ({ token: item.text, words: result.words }),
    };
    expect(
      await reader({ ...selection, cached: () => ({ text: "wrod", words: [word], spelling }) }),
    ).toEqual({ text: "wrod", words: [word], fixes: [{ token: "wrod", words: ["word"] }] });
    const reread: SemanticSpelling = { ...spelling, cached: () => suggestion };
    const retryReading: SemanticSpelling = {
      ...spelling,
      suggest: async () => null,
      retry: async () => reread,
    };
    expect(
      await reader({
        ...selection,
        cached: () => ({ text: "wrod", words: [word], spelling: retryReading }),
      }),
    ).toEqual({ text: "wrod", words: [word], fixes: [{ token: "wrod", words: ["word"] }] });
    const save = vi.fn();
    record({
      get current() {
        return active();
      },
      count: 2,
      record: save,
    });
    expect(save.mock.calls).toEqual([[0], [1]]);
    expect(await reader({ ...selection, cached: () => null })).toEqual({
      text: "ink",
      fixes: [],
      words: [],
    });
    let finish!: (text: string) => void;
    const pending = new Promise<string>((resolve) => {
      finish = resolve;
    });
    const task = reader({
      get current() {
        return active();
      },
      enabled: true,
      cached: () => null,
      read: () => pending,
    });
    await Promise.resolve();
    await host.disable("handwriting");
    record({
      get current() {
        return active();
      },
      count: 1,
      record: save,
    });
    expect(save).toHaveBeenCalledTimes(2);
    finish("stale");
    expect(await task).toEqual({ text: "", fixes: [], words: [] });
    expect(disposed).toHaveBeenCalledOnce();
    await host.dispose();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
