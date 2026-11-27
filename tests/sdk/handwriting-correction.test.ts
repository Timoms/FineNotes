import { expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { handwritingProvider } from "../../src/plugin-host/handwriting";
import { PluginHost } from "../../src/plugin-host/host";
import { handwritingPlugin } from "../../src/plugins/handwriting";
import type { DocumentService, WordCorrection } from "../../src/sdk";

it("offers correction choices and ignores stale actions after disable", async () => {
  vi.useFakeTimers();
  vi.stubGlobal("window", globalThis);
  try {
    let tapped!: (word: WordCorrection) => void;
    let active!: () => boolean;
    let menu!: Parameters<WordCorrection["show"]>[0];
    const dispose = vi.fn();
    const answer = vi.fn(async () => {});
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [handwritingPlugin()],
      services: {
        commands: commands.provider,
        document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
        handwriting: handwritingProvider({
          background: () => null,
          wordCheck: () => null,
          registerSelectionReader: () => ({ dispose() {} }),
          watchWordChecking: () => ({ dispose() {} }),
          watchWordCorrections: (_view, current, _resources, listener) => {
            active = current;
            tapped = listener;
            return { dispose };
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
    const word: WordCorrection = {
      read: "wrod!",
      suggestions: ["word"],
      margin: 0.5,
      threshold: 1,
      get current() {
        return active();
      },
      replace: (text) => `${text}!`,
      show: (content) => {
        menu = content;
      },
      edit: () => {},
      answer,
    };
    tapped(word);
    expect(menu.chips).toEqual(["word"]);
    expect(menu.rows.map((row) => row.label)).toEqual([
      "Correct the reading…",
      "That's what I wrote",
      "Add to dictionary",
    ]);
    menu.onChip("word");
    expect(answer).toHaveBeenCalledWith("misread", "word!");
    let submit!: (text: string) => void;
    const spelling: WordCorrection = {
      ...word,
      margin: 2,
      get current() {
        return active();
      },
      edit: (callback) => {
        submit = callback;
      },
    };
    tapped(spelling);
    expect(menu.chips).toEqual([]);
    expect(menu.rows[0].sub).toBe("Closest word: word");
    expect(menu.rows.map((row) => row.label)).toEqual([
      "That's what I wrote",
      "Add to dictionary",
      "Correct the reading…",
    ]);
    menu.rows[2].run();
    submit("corrected");
    expect(answer).toHaveBeenLastCalledWith("misread", "corrected");
    await host.disable("handwriting");
    menu.rows[1].run();
    submit("stale");
    expect(answer).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledOnce();
    await host.dispose();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
