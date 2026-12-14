import { type App, Notice } from "obsidian";
import { availablePath, parentFolder } from "../canvas/image-raster";
import { stripInkSuffix } from "../model/new-notebook";

interface Recovery {
  source: string;
  contents: string;
  writing: boolean;
}

// A closed or replaced view may no longer be reachable when the vault rejects a write.
const pending = new WeakMap<App, Map<object, Recovery>>();

export function keepNotebookRecovery(
  app: App,
  key: object,
  source: string,
  contents: string,
): Promise<void> {
  let drafts = pending.get(app);
  if (!drafts) pending.set(app, (drafts = new Map<object, Recovery>()));
  const draft = { source, contents, writing: false };
  drafts.set(key, draft);
  return saveRecovery(app, drafts, key, draft);
}

export function hasNotebookRecoveries(app: App): boolean {
  return (pending.get(app)?.size ?? 0) > 0;
}

/** Write new files only. An unavailable vault leaves the draft available for retry. */
export async function saveNotebookRecoveries(app: App): Promise<void> {
  const drafts = pending.get(app);
  if (!drafts) return;
  for (const [key, draft] of [...drafts]) {
    await saveRecovery(app, drafts, key, draft);
  }
}

async function saveRecovery(
  app: App,
  drafts: Map<object, Recovery>,
  key: object,
  draft: Recovery,
): Promise<void> {
  if (draft.writing || drafts.get(key) !== draft) return;
  draft.writing = true;
  try {
    const name = stripInkSuffix(draft.source.split("/").pop() ?? "Notebook");
    const path = availablePath(
      parentFolder(draft.source),
      `${name} (recovered)`,
      "notebook.md",
      (candidate) => app.vault.getAbstractFileByPath(candidate) !== null,
    );
    await app.vault.create(path, draft.contents);
    if (drafts.get(key) === draft) drafts.delete(key);
    new Notice(`FolioWorks: unsaved edits were kept in "${path}".`, 0);
  } catch {
    new Notice(
      `FolioWorks: recovery for "${draft.source}" is only in memory. Keep Obsidian open and use “Save pending notebook recovery copies” to retry.`,
      0,
    );
  } finally {
    draft.writing = false;
  }
}
