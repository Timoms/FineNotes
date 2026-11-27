import { expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { correctionLines, parseCorrections } from "../../src/recognition/hwr/corrections";
import { WordCheck, correctionsPath } from "../../src/view/word-check";

vi.mock("obsidian", () => import("./fake-obsidian"));

it("persists a correction for subsequent checking and handwriting training", async () => {
  const files = new Map<string, string>();
  const folders = new Set<string>();
  const adapter = {
    exists: async (path: string) => files.has(path) || folders.has(path),
    read: async (path: string) => files.get(path) ?? "",
    mkdir: async (path: string) => void folders.add(path),
    write: async (path: string, contents: string) => void files.set(path, contents),
  };
  const app = { vault: { adapter } } as unknown as App;
  const create = () =>
    new WordCheck(
      app,
      () => "plugin",
      async () => "word",
    );
  const word = { text: "wrod", strokeIds: ["s1"] };
  const strokes = [{ id: "s1", tool: "pen" as const, color: "#000", size: 2, pts: [0, 0, 0.5] }];
  const check = create();
  expect(await check.flags("test.notebook.md", "page", [word])).toEqual([word]);
  await check.record(
    { note: "test.notebook.md", pageId: "page", word, strokes },
    "misread",
    "word",
  );

  const saved = parseCorrections(files.get(correctionsPath("plugin")) ?? null);
  expect(correctionLines(saved)).toEqual([
    { text: "word", strokes: [{ pts: strokes[0].pts, t0: null }] },
  ]);
  const reopened = create();
  expect(await reopened.flags("test.notebook.md", "page", [word])).toEqual([]);
  expect(reopened.count).toBe(1);
});
