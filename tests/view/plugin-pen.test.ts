import { describe, expect, it, vi } from "vitest";

vi.mock("obsidian", () => import("./fake-obsidian"));
const { InkView } = await import("../../src/view/ink-view");

describe("SDK pen start lifetime", () => {
  it("finishes an active stroke only on the original document", () => {
    const document = {};
    const finishPluginPen = vi.fn();
    const surface = { document, finishPluginPen };
    const view = Object.assign(Object.create(InkView.prototype), { doc: document, surface });
    const first = view.registerPenStart(
      () => true,
      () => {},
    );
    first.dispose();
    first.dispose();
    expect(finishPluginPen).toHaveBeenCalledOnce();

    const second = view.registerPenStart(
      () => true,
      () => {},
    );
    view.doc = {};
    surface.document = view.doc;
    second.dispose();
    expect(finishPluginPen).toHaveBeenCalledOnce();
  });

  it("finishes and saves active ink before unloading its own file", async () => {
    const calls: string[] = [];
    const document = {};
    const file = {};
    const surface = {
      document,
      finishPluginPen: () => {
        calls.push("finish");
        return true;
      },
    };
    const view = Object.assign(Object.create(InkView.prototype), {
      doc: document,
      file,
      surface,
      audio: {
        finishForUnload: async () => {
          calls.push("audio");
          return false;
        },
      },
      encoder: { touchAll: () => calls.push("touch") },
      saveNow: async () => {
        calls.push("save");
      },
    });
    await view.onUnloadFile(file);
    expect(calls).toEqual(["finish", "audio", "touch", "save"]);
  });

  it("does not finish or save a replacement document on file unload", async () => {
    const finishPluginPen = vi.fn(() => true);
    const saveNow = vi.fn(async () => {});
    const view = Object.assign(Object.create(InkView.prototype), {
      doc: {},
      file: {},
      surface: { document: {}, finishPluginPen },
      saveNow,
    });
    await view.onUnloadFile({});
    expect(finishPluginPen).not.toHaveBeenCalled();
    expect(saveNow).not.toHaveBeenCalled();
  });

  it.each(["document", "file"])(
    "does not save after the %s changes during audio shutdown",
    async (change) => {
      const document = {};
      const file = {};
      let finishAudio!: (finished: boolean) => void;
      const saveNow = vi.fn(async () => {});
      const touchAll = vi.fn();
      const view = Object.assign(Object.create(InkView.prototype), {
        doc: document,
        file,
        surface: { document, finishPluginPen: () => true },
        audio: {
          finishForUnload: () =>
            new Promise<boolean>((resolve) => {
              finishAudio = resolve;
            }),
        },
        encoder: { touchAll },
        saveNow,
      });
      const unloading = view.onUnloadFile(file);
      if (change === "document") view.doc = {};
      else view.file = {};
      finishAudio(true);
      await unloading;
      expect(touchAll).not.toHaveBeenCalled();
      expect(saveNow).not.toHaveBeenCalled();
    },
  );

  it("does not finish a replacement binding when an older handle is disposed", () => {
    const document = {};
    const finishPluginPen = vi.fn();
    const view = Object.assign(Object.create(InkView.prototype), {
      doc: document,
      surface: { document, finishPluginPen },
    });
    const first = view.registerPenStart(
      () => true,
      () => {},
    );
    const second = view.registerPenStart(
      () => true,
      () => {},
    );
    first.dispose();
    expect(finishPluginPen).not.toHaveBeenCalled();
    second.dispose();
    expect(finishPluginPen).toHaveBeenCalledOnce();
  });
});
