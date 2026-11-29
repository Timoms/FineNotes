import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { prepareImageBytes, loadImage, saveImageAttachment } =
  await import("../../src/view/image-import");
let fail: boolean;
let tags: string[];
const revoke = vi.fn();
const remove = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  fail = false;
  tags = [];
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:svg");
  vi.spyOn(URL, "revokeObjectURL").mockImplementation(revoke);
  vi.stubGlobal("createEl", (tag: string) => {
    tags.push(tag);
    return {
      naturalWidth: 100,
      naturalHeight: 80,
      removeAttribute: remove,
      onload: () => {},
      onerror: () => {},
      decode: async () => {},
      set src(_value: string) {
        queueMicrotask(() => (fail ? this.onerror() : this.onload()));
      },
    };
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
describe("original SVG import and decoding", () => {
  it("preserves SVG bytes and extension without making any raster canvas", async () => {
    const bytes = new TextEncoder().encode(
      '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"/>',
    ).buffer;
    const prepared = await prepareImageBytes(bytes, "image/svg+xml");
    expect(prepared.bytes).toBe(bytes);
    expect(prepared).toMatchObject({ mime: "image/svg+xml", ext: "svg", width: 100, height: 80 });
    expect(tags).toEqual(["img"]);
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:svg");
    expect(remove).toHaveBeenCalledWith("src");
  });
  it("retains the blob URL until its vector source is released", async () => {
    const loaded = await loadImage(new ArrayBuffer(0), "image/svg+xml");
    expect(revoke).not.toHaveBeenCalled();
    loaded.release();
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:svg");
  });
  it("revokes failed decodes", async () => {
    fail = true;
    await expect(loadImage(new ArrayBuffer(0), "image/svg+xml")).rejects.toThrow("decoded");
    expect(revoke).toHaveBeenCalledExactlyOnceWith("blob:svg");
  });
});

describe("image attachment writes", () => {
  const png = { bytes: new ArrayBuffer(1), ext: "png", mime: "image/png", width: 1, height: 1 };

  it("does not write after the originating selection stops during directory creation", async () => {
    let current = true;
    const createBinary = vi.fn();
    const app = {
      vault: {
        getAbstractFileByPath: () => null,
        getFolderByPath: () => null,
        createFolder: async () => {
          current = false;
        },
        createBinary,
      },
    } as unknown as App;
    await expect(
      saveImageAttachment(app, png, "Sticker", "note.md", "Stickers/Mine", () => current),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(createBinary).not.toHaveBeenCalled();
  });

  it("reserves simultaneous paths and releases a failed write", async () => {
    let failFirst!: (error: Error) => void;
    const firstWrite = new Promise<never>((_, reject) => {
      failFirst = reject;
    });
    const createBinary = vi
      .fn(async (path: string) => ({ path }))
      .mockImplementationOnce(() => firstWrite);
    const app = {
      vault: {
        getAbstractFileByPath: (path: string) => (path.endsWith("/Sticker.png") ? {} : null),
        getFolderByPath: () => ({}),
        createBinary,
      },
    } as unknown as App;
    const save = () => saveImageAttachment(app, png, "Sticker", "note.md", "Stickers/Mine");
    const first = save();
    const failed = expect(first).rejects.toThrow("write failed");
    await expect(save()).resolves.toMatchObject({ path: "Stickers/Mine/Sticker 2.png" });
    failFirst(new Error("write failed"));
    await failed;
    await expect(save()).resolves.toMatchObject({ path: "Stickers/Mine/Sticker 1.png" });
  });
});
