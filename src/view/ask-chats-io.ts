/**
 * Saved Ask AI chats on disk: one markdown note per conversation (the format
 * is `ask-chat-file.ts`'s) in the notebook's AI chats folder, which the view
 * resolves (its own setting, else "AI chats" beside the notebook).
 */

import { type App, TFile, normalizePath } from "obsidian";
import type { ChatFile } from "../recognition/ai-chat";
import { attachKind, attachmentFromBytes } from "../recognition/ask-attachments";
import {
  type SavedChat,
  buildChatFile,
  chatFileName,
  chatTitle,
  parseChatFile,
} from "../recognition/ask-chat-file";
import { withNewVaultOutput } from "./vault-output";

export interface SavedChatEntry {
  path: string;
  title: string;
  /** ISO time of its first question; "" when unknown. */
  created: string;
}

export interface ChatRevision {
  readonly path: string;
  readonly file: TFile;
  readonly content: string;
}

class ChatSaveConflict extends Error {}

/** Update an unchanged saved chat or preserve the local conversation in a new note. */
export async function writeChat(
  app: App,
  chat: SavedChat,
  previous: ChatRevision | null,
  folder: string,
  current: () => boolean,
): Promise<{ revision: ChatRevision; conflicted: boolean }> {
  const requireCurrent = (): void => {
    if (!current()) throw new Error("The chat is unavailable.");
  };
  requireCurrent();
  const vault = app.vault;
  const content = buildChatFile(chat);
  if (previous && vault.getFileByPath(previous.path) === previous.file) {
    try {
      await vault.process(previous.file, (latest) => {
        requireCurrent();
        if (
          previous.file.path !== previous.path ||
          vault.getFileByPath(previous.path) !== previous.file ||
          latest !== previous.content
        )
          throw new ChatSaveConflict("The saved chat changed.");
        return content;
      });
      return { revision: { ...previous, content }, conflicted: false };
    } catch (error) {
      if (!(error instanceof ChatSaveConflict)) throw error;
    }
  }
  requireCurrent();
  const preferred = normalizePath(`${folder}/${chatFileName(chat)}`);
  const file = await withNewVaultOutput(vault, preferred, "md", (path) => {
    requireCurrent();
    return vault.create(path, content);
  });
  return { revision: { file, path: file.path, content }, conflicted: previous !== null };
}

/** Move a saved chat to the trash the user chose in Obsidian's settings. */
export async function trashChat(
  app: App,
  revision: ChatRevision,
  current: () => boolean,
): Promise<void> {
  const { file, path, content } = revision;
  const vault = app.vault;
  if (!current()) throw new Error("The chat is unavailable.");
  if (
    file.path !== path ||
    vault.getFileByPath(path) !== file ||
    (await vault.read(file)) !== content
  )
    throw new Error("The saved chat changed. Open it again before removing it.");
  if (!current()) throw new Error("The chat is unavailable.");
  if (file.path !== path || vault.getFileByPath(path) !== file)
    throw new Error("The saved chat moved or was replaced.");
  await app.fileManager.trashFile(file);
}

/** A saved chat, or null when the note is gone or is not one. */
export async function readChat(
  app: App,
  path: string,
): Promise<{ chat: SavedChat; revision: ChatRevision } | null> {
  const file = app.vault.getFileByPath(path);
  if (!file) return null;
  const content = await app.vault.read(file);
  const chat = parseChatFile(content);
  return chat ? { chat, revision: { file, path, content } } : null;
}

/** The saved chats in `folder` of the notebook at `notebookPath`, newest first. */
export async function listChats(
  app: App,
  notebookPath: string,
  folder: string,
): Promise<SavedChatEntry[]> {
  const dir = app.vault.getFolderByPath(normalizePath(folder));
  if (!dir) return [];
  const entries: SavedChatEntry[] = [];
  for (const child of dir.children) {
    if (!(child instanceof TFile) || child.extension !== "md") continue;
    const chat = parseChatFile(await app.vault.cachedRead(child));
    if (!chat) continue;
    // Several notebooks can share a folder: keep the ones that link to this one.
    const target =
      app.metadataCache.getFirstLinkpathDest(chat.notebookLink, child.path)?.path ?? chat.notebook;
    if (target !== notebookPath) continue;
    entries.push({ path: child.path, title: chatTitle(chat.turns), created: chat.created });
  }
  return entries.sort((a, b) => b.created.localeCompare(a.created));
}

/** A vault file as an attachment, or null when it is gone or is a kind the AI cannot read. */
export async function readAttachment(app: App, path: string): Promise<ChatFile | null> {
  const file = app.vault.getFileByPath(path);
  if (!file || !attachKind(file.name)) return null;
  const bytes = new Uint8Array(await app.vault.readBinary(file));
  return attachmentFromBytes(file.name, bytes, file.path);
}

/** Every vault file a chat can attach, newest first. */
export function attachableFiles(app: App): TFile[] {
  return app.vault
    .getFiles()
    .filter((file) => attachKind(file.name) !== null)
    .sort((a, b) => b.stat.mtime - a.stat.mtime);
}
