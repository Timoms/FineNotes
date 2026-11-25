import { describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";
import type { ToolbarItemChoice } from "../../src/model/toolbar-items";

vi.mock("obsidian", () => import("../fakes/obsidian"));
const { ToolbarEditorModal } = await import("../../src/view/toolbar-editor-modal");

class PreviewEl extends FakeEl {
  dataset: Record<string, string> = {};

  override createEl(tag: string, info?: string | { cls?: string; text?: string }): PreviewEl {
    const child = new PreviewEl(tag, info);
    this.append(child);
    return child;
  }
}

describe("toolbar editor preview", () => {
  it("divides unused slots between flexible spaces without adding empty slots", () => {
    const items: ToolbarItemChoice[] = [
      ...Array.from({ length: 9 }, (_, i) => ({
        id: "fixed-space" as const,
        key: String(i),
        visible: true,
        group: "strip" as const,
      })),
      { id: "flexible-space", key: "a", visible: true, group: "strip" },
      { id: "group", key: "group", visible: true, group: "strip" },
      { id: "flexible-space", key: "b", visible: true, group: "strip", container: "group" },
    ];
    const editor = Object.assign(Object.create(ToolbarEditorModal.prototype), { items }) as {
      area(host: HTMLElement, destination: string, label: string): void;
    };
    const host = new PreviewEl();
    editor.area(host as unknown as HTMLElement, "strip", "Menu strip");

    const list = host.find("finenotes-x-strip-preview")!;
    const flexible = list.findAll("is-flexible-space");
    expect(flexible).toHaveLength(2);
    expect(flexible.map((tile) => tile.style["--preview-slots"])).toEqual(["7.5", "7.5"]);
    expect(list.find("finenotes-x-strip-preview-pill")?.style["--preview-slots"]).toBe("7.5");
    expect(list.findAll("finenotes-x-strip-empty-slot")).toHaveLength(0);
    expect(host.find("finenotes-x-strip-slot-count")?.text).toBe("10 / 25 slots");
  });

  it("adds new plugin actions to the catalogue, off the strip, and hides those of stopped plugins", () => {
    const contributed = [
      { id: "demo/go", label: "Go", icon: "star" },
      { id: "pen/button", legacyToolbarId: "pen", label: "Pen", icon: "pen" },
    ];
    const editor = new ToolbarEditorModal(
      {} as never,
      [
        { id: "gone/old", visible: true, group: "strip" },
        { id: "pen", visible: true, group: "strip" },
      ],
      () => undefined,
      undefined,
      undefined,
      undefined,
      () => contributed,
    ) as unknown as {
      items: ToolbarItemChoice[];
      area(host: HTMLElement, destination: string, label: string): void;
    };
    // Kept, so the layout survives the plugin being off; the new action is not placed.
    expect(editor.items.find((item) => item.id === "gone/old")?.visible).toBe(true);
    expect(editor.items.find((item) => item.id === "demo/go")).toEqual({
      id: "demo/go",
      visible: false,
      group: "strip",
    });

    const strip = new PreviewEl();
    editor.area(strip as unknown as HTMLElement, "strip", "Menu strip");
    expect(strip.findAll("is-gone/old")).toHaveLength(0);
    expect(strip.findAll("is-pen")).toHaveLength(1);

    const content = new PreviewEl();
    Object.assign(editor, { contentEl: content });
    (editor as unknown as { render(): void }).render();
    const library = content.find("finenotes-x-strip-catalogue")!;
    expect(library.findAll("is-demo/go")).toHaveLength(1);
    expect(library.findAll("is-gone/old")).toHaveLength(0);
  });

  it("keeps a migrated built-in in its saved slot without adding a duplicate", () => {
    let contributed = [
      {
        id: "page-bookmarks/button",
        legacyToolbarId: "bookmark-page",
        label: "Toggle page bookmark",
        icon: "bookmark",
      },
    ];
    const editor = new ToolbarEditorModal(
      {} as never,
      [{ id: "bookmark-page", visible: true, group: "strip" }],
      () => undefined,
      undefined,
      undefined,
      undefined,
      () => contributed,
    ) as unknown as { items: ToolbarItemChoice[]; specOf(id: string): unknown };
    expect(editor.items.find((item) => item.id === "bookmark-page")?.visible).toBe(true);
    expect(editor.items.some((item) => item.id === "page-bookmarks/button")).toBe(false);
    expect(editor.specOf("bookmark-page")).toBeDefined();
    contributed = [];
    expect(editor.specOf("bookmark-page")).toBeUndefined();
    expect(editor.items.find((item) => item.id === "bookmark-page")?.visible).toBe(true);
  });
});
