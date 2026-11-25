/**
 * Reading a picture library folder from the vault, for the `content`
 * capability (src/plugin-host/content.ts).
 */

import { type App, TFile, TFolder } from "obsidian";
import { isImagePath } from "../canvas/image-raster";
import type { LibraryFolder, LibraryImage } from "../sdk/content";

/** The pictures directly in `folder`, and its direct subfolders; null when there is no such folder. */
export function listLibraryFolder(
  app: App,
  folder: string,
): { images: LibraryImage[]; folders: LibraryFolder[] } | null {
  const root = app.vault.getFolderByPath(folder);
  if (!(root instanceof TFolder)) return null;
  const imagesIn = (parent: TFolder): LibraryImage[] =>
    parent.children
      .filter((child): child is TFile => child instanceof TFile && isImagePath(child.path))
      .map((file) => ({
        path: file.path,
        name: file.basename,
        preview: app.vault.getResourcePath(file),
      }));
  const folders: LibraryFolder[] = root.children
    .filter((child): child is TFolder => child instanceof TFolder)
    .map((child) => ({ name: child.name, path: child.path, images: imagesIn(child) }));
  return { images: imagesIn(root), folders };
}
