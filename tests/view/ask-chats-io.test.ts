import type { App } from "obsidian";
import { describe, expect, it, vi } from "vitest";
import type { SavedChat } from "../../src/sdk";
import { TFile } from "./fake-obsidian";

vi.mock("obsidian", () => import("./fake-obsidian"));

const { buildChatFile } = await import("../../src/recognition/ask-chat-file");
const { readChat, trashChat, writeChat } = await import("../../src/view/ask-chats-io");

const folder = "Disposable chats";
const chat = (answer: string): SavedChat => ({
  notebook: "Disposable.notebook.md",
  totalPages: 1,
  created: "2026-01-01T12:00:00Z",
  turns: [
    { role: "user", text: "What is here?" },
    { role: "assistant", text: answer },
  ],
});

function vaultFixture() {
  const files = new Map<string, { file: TFile; content: string }>();
  const find = (path: string) => files.get(path)?.file ?? null;
  const write = (path: string, content: string) => {
    const file = new TFile(path);
    files.set(path, { file, content });
    return file;
  };
  const trashFile = vi.fn(async (file: TFile) => {
    files.delete(file.path);
  });
  const create = vi.fn(async (path: string, content: string) => write(path, content));
  let queue = Promise.resolve();
  const process = vi.fn((file: TFile, update: (content: string) => string) => {
    const result = queue.then(() => {
      const record = files.get(file.path)!;
      record.content = update(record.content);
      return record.content;
    });
    queue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  });
  const app = {
    vault: {
      getFileByPath: find,
      getAbstractFileByPath: find,
      getFolderByPath: () => ({ children: [...files.values()].map(({ file }) => file) }),
      read: vi.fn(async (file: TFile) => files.get(file.path)!.content),
      process,
      create,
    },
    fileManager: { trashFile },
  } as unknown as App;
  return { app, files, create, process, trashFile, write };
}

describe("saved Ask chat revisions", () => {
  it("updates an unchanged chat and returns the exact next revision", async () => {
    const { app, files, process } = vaultFixture();
    const first = await writeChat(app, chat("Initial"), null, folder, () => true);
    const opened = await readChat(app, first.revision.path);
    const second = await writeChat(app, chat("Follow-up"), opened!.revision, folder, () => true);
    expect(process).toHaveBeenCalledOnce();
    expect(second).toEqual({
      revision: { ...first.revision, content: buildChatFile(chat("Follow-up")) },
      conflicted: false,
    });
    expect(files.size).toBe(1);
  });

  it("preserves an external edit that lands before the in-transaction comparison", async () => {
    const { app, files, process } = vaultFixture();
    const { revision } = await writeChat(app, chat("Initial"), null, folder, () => true);
    const queuedProcess = process.getMockImplementation()!;
    const existing = files.get(revision.path)!;
    process.mockImplementationOnce((file, update) => {
      existing.content = "Externally edited\r\n";
      return queuedProcess(file, update);
    });
    const result = await writeChat(app, chat("Local answer"), revision, folder, () => true);
    expect(result.conflicted).toBe(true);
    expect(result.revision.path).not.toBe(revision.path);
    expect(existing.content).toBe("Externally edited\r\n");
    expect(files.get(result.revision.path)?.content).toContain("Local answer");
  });

  it("keeps both results when two views save from the same revision", async () => {
    const { app, files } = vaultFixture();
    const { revision } = await writeChat(app, chat("Initial"), null, folder, () => true);
    const [first, second] = await Promise.all([
      writeChat(app, chat("First"), revision, folder, () => true),
      writeChat(app, chat("Second"), revision, folder, () => true),
    ]);
    expect(first.conflicted).toBe(false);
    expect(second.conflicted).toBe(true);
    expect(files.get(first.revision.path)?.content).toContain("First");
    expect(files.get(second.revision.path)?.content).toContain("Second");
  });

  it("preserves the previous revision after an I/O failure and can retry it", async () => {
    const { app, files, create, process } = vaultFixture();
    const { revision } = await writeChat(app, chat("Initial"), null, folder, () => true);
    process.mockRejectedValueOnce(new Error("Disk full"));
    await expect(writeChat(app, chat("Next"), revision, folder, () => true)).rejects.toThrow(
      "Disk full",
    );
    expect(create).toHaveBeenCalledOnce();
    expect(files.get(revision.path)?.content).toBe(revision.content);
    await expect(
      writeChat(app, chat("Retry"), revision, folder, () => true),
    ).resolves.toMatchObject({ conflicted: false });
    expect(files.get(revision.path)?.content).toContain("Retry");
  });

  it("cannot update or create a chat after its view becomes stale", async () => {
    const { app, files, create } = vaultFixture();
    const { revision } = await writeChat(app, chat("Initial"), null, folder, () => true);
    let live = true;
    const saving = writeChat(app, chat("Late answer"), revision, folder, () => live);
    live = false;
    await expect(saving).rejects.toThrow("unavailable");
    expect(create).toHaveBeenCalledOnce();
    expect(files.get(revision.path)?.content).toBe(revision.content);
  });

  it("keeps an edited or replaced chat when turning saving off", async () => {
    const { app, files, trashFile, write } = vaultFixture();
    const { revision } = await writeChat(app, chat("Initial"), null, folder, () => true);
    files.get(revision.path)!.content += "\nExternal edit";
    await expect(trashChat(app, revision, () => true)).rejects.toThrow("changed");
    write(revision.path, "Unrelated replacement");
    await expect(trashChat(app, revision, () => true)).rejects.toThrow("changed");
    expect(trashFile).not.toHaveBeenCalled();
    expect(files.get(revision.path)?.content).toBe("Unrelated replacement");
  });
});
