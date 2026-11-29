import { normalizePath, type TFile, type Vault } from "obsidian";
import { availablePath, parentFolder } from "../canvas/image-raster";

/** Reserve output paths across FineNotes views sharing a vault. */
const pendingPaths = new WeakMap<Vault, Set<string>>();
const notebookWrites = new WeakMap<Vault, Promise<void>>();

/** Keep notebook name allocation and its staged files together until the write settles. */
export function withNotebookOutput(vault: Vault, write: () => Promise<TFile>): Promise<TFile> {
  const pending = notebookWrites.get(vault) ?? Promise.resolve();
  const result = pending.then(write);
  notebookWrites.set(
    vault,
    result.then(
      () => undefined,
      () => undefined,
    ),
  );
  return result;
}

export async function withNewVaultOutput<Result>(
  vault: Vault,
  preferred: string,
  extension: string,
  write: (path: string) => Promise<Result>,
): Promise<Result> {
  const folder = parentFolder(preferred);
  if (folder && !vault.getFolderByPath(folder)) {
    try {
      await vault.createFolder(folder);
    } catch (error) {
      if (!vault.getFolderByPath(folder)) throw error;
    }
  }
  let reservations = pendingPaths.get(vault);
  if (!reservations) {
    reservations = new Set();
    pendingPaths.set(vault, reservations);
  }
  const pending = reservations;
  const collisions = new Set<string>();
  const dir = folder ? vault.getFolderByPath(folder) : vault.getRoot();
  const indexed = new Set(dir?.children?.map((child) => child.path.toLowerCase()));
  const exists = (path: string): boolean => {
    const key = path.toLowerCase();
    return (
      pending.has(key) ||
      collisions.has(key) ||
      indexed.has(key) ||
      vault.getAbstractFileByPath(path) !== null
    );
  };
  const base = preferred.slice(folder ? folder.length + 1 : 0, -(extension.length + 1));
  for (let attempt = 0; attempt < 5; attempt++) {
    const path = normalizePath(availablePath(folder, base, extension, exists));
    if (exists(path)) continue;
    const key = path.toLowerCase();
    pending.add(key);
    try {
      return await write(path);
    } catch (error) {
      if (
        !(error instanceof Error) ||
        (error.message !== "File already exists." &&
          error.message !== "Destination file already exists!")
      )
        throw error;
      collisions.add(key);
    } finally {
      pending.delete(key);
    }
  }
  throw new Error("Could not allocate an output filename.");
}
