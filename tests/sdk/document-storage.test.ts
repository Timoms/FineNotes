import { describe, expect, it } from "vitest";
import { companionPath, DocumentStorageManager } from "../../src/plugin-host/document-storage";
import type { PluginSession } from "../../src/plugin-host/host";
import type { ViewContext } from "../../src/sdk";

function setup() {
  const files = new Map<string, string>();
  let note = "Notes/Draft.notebook.md";
  const store = new DocumentStorageManager({
    notePath: () => note,
    read: async (path) => files.get(path) ?? null,
    write: async (path, text) => {
      files.set(path, text);
    },
    move: async (from, to) => {
      files.set(to, files.get(from)!);
      files.delete(from);
    },
    copy: async (from, to) => {
      files.set(to, files.get(from)!);
    },
  });
  const session = {
    pluginId: "watermark",
    resources: { signal: new AbortController().signal, add: (resource: unknown) => resource },
    isCurrent: () => true,
    guard: (callback: unknown) => callback,
  } as unknown as PluginSession;
  const view = {
    id: "view",
    document: "doc",
    documentEpoch: 0,
    resources: { add: (resource: unknown) => resource },
  } as ViewContext;
  const service = store.provider(session);
  const open = () =>
    service.open(view, "settings", { text: "default" }, (raw) => raw as { text: string });
  return {
    files,
    store,
    service,
    view,
    open,
    setNote: (path: string) => {
      note = path;
    },
  };
}

describe("document companion storage", () => {
  it("uses visible sidecars and does not create one merely by opening", async () => {
    const h = setup();
    expect(companionPath("Notes/Draft.notebook.md")).toBe("Notes/Draft.notebook.fnplugins.json");
    expect(companionPath("Notes/Legacy.ink.md")).toBe("Notes/Legacy.ink.fnplugins.json");
    expect(companionPath("Notes/Frontmatter.md")).toBe("Notes/Frontmatter.fnplugins.json");
    expect(companionPath("Notes/Draft.pdf")).toBeNull();
    const value = await h.open();
    expect(value.get()).toEqual({ text: "default" });
    expect(value.hasOverride).toBe(false);
    expect(h.files.size).toBe(0);
  });

  it("compares revisions and preserves records from other plugins", async () => {
    const h = setup();
    h.files.set(
      "Notes/Draft.notebook.fnplugins.json",
      JSON.stringify({
        format: 1,
        revision: 4,
        plugins: { unknown: { schemaVersion: 3, value: { keep: true } } },
      }),
    );
    const first = await h.open();
    const stale = await h.open();
    const oldRevision = stale.revision;
    await first.update({ text: "new" }, first.revision);
    expect(first.revision).toBe(5);
    expect(stale.get()).toEqual({ text: "new" });
    await expect(stale.update({ text: "stale" }, oldRevision)).rejects.toMatchObject({
      code: "Conflict",
    });
    expect(JSON.parse(h.files.get("Notes/Draft.notebook.fnplugins.json")!)).toMatchObject({
      revision: 5,
      plugins: {
        unknown: { schemaVersion: 3, value: { keep: true } },
        watermark: { value: { settings: { text: "new" } } },
      },
    });
  });

  it("retains corrupt data and undecodable values", async () => {
    const h = setup();
    const path = "Notes/Draft.notebook.fnplugins.json";
    h.files.set(path, "{broken");
    await expect(h.open()).rejects.toMatchObject({ code: "StorageFailure" });
    expect(h.files.get(path)).toBe("{broken");
    h.files.set(
      path,
      JSON.stringify({
        format: 1,
        revision: 1,
        plugins: { watermark: { schemaVersion: 1, value: { settings: 2 } } },
      }),
    );
    await expect(
      h.service.open(h.view, "settings", { text: "default" }, () => {
        throw new Error("bad");
      }),
    ).rejects.toMatchObject({ code: "StorageFailure" });
    expect(JSON.parse(h.files.get(path)!)).toMatchObject({ revision: 1 });
  });

  it("keeps persistent companion history separate from notebook edits", async () => {
    const h = setup();
    const value = await h.open();
    await value.setUndoable({ text: "one" }, value.revision);
    await value.setUndoable({ text: "two" }, value.revision);
    await h.service.undo(h.view);
    await h.service.undo(h.view);
    expect((await h.open()).hasOverride).toBe(false);
    await h.service.redo(h.view);
    await h.service.redo(h.view);
    expect((await h.open()).get()).toEqual({ text: "two" });
    const file = JSON.parse(h.files.get("Notes/Draft.notebook.fnplugins.json")!);
    expect(file.history.undo).toHaveLength(2);
  });

  it("moves or copies only an existing companion without replacing a destination", async () => {
    const h = setup();
    await h.store.moveNotebook("Notes/Draft.notebook.md", "Notes/Renamed.notebook.md");
    expect(h.files.size).toBe(0);
    await (await h.open()).update({ text: "kept" }, 0);
    await h.store.copyNotebook("Notes/Draft.notebook.md", "Notes/Copy.notebook.md");
    expect(h.files.get("Notes/Copy.notebook.fnplugins.json")).toBe(
      h.files.get("Notes/Draft.notebook.fnplugins.json"),
    );
    await h.store.moveNotebook("Notes/Draft.notebook.md", "Notes/Renamed.notebook.md");
    expect(h.files.has("Notes/Draft.notebook.fnplugins.json")).toBe(false);
    h.setNote("Notes/Renamed.notebook.md");
    expect((await h.open()).get()).toEqual({ text: "kept" });
    await expect(
      h.store.copyNotebook("Notes/Renamed.notebook.md", "Notes/Copy.notebook.md"),
    ).rejects.toThrow("already exists");
  });
});
