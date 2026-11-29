import { normalizePath, type TFile, type Vault } from "obsidian";
import { baseNameOf } from "../audio/recording";
import { availablePath, parentFolder } from "../canvas/image-raster";

/** Keep concurrent FineNotes audio writes apart across views sharing a vault. */
const pendingPaths = new WeakMap<Vault, Set<string>>();

export async function createAudioOutput(
  vault: Vault,
  preferred: string,
  extension: string,
  create: (path: string) => Promise<TFile>,
): Promise<TFile> {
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
  const exists = (path: string): boolean =>
    pending.has(path) || collisions.has(path) || vault.getAbstractFileByPath(path) !== null;
  const base = baseNameOf(preferred);
  for (let attempt = 0; attempt < 5; attempt++) {
    const path = normalizePath(availablePath(folder, base, extension, exists));
    if (exists(path)) continue;
    pending.add(path);
    try {
      return await create(path);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "File already exists.") throw error;
      collisions.add(path);
    } finally {
      pending.delete(path);
    }
  }
  throw new Error("Could not allocate an audio output filename.");
}
