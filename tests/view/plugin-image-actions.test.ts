import { describe, expect, it, vi } from "vitest";
import { blankPage, emptyDocument } from "../../src/model/document";
import { History } from "../../src/model/history";
import type * as ImageImport from "../../src/view/image-import";
import type { Command } from "../../src/model/commands";
import { PluginHost } from "../../src/plugin-host/host";
import { EditingActionsRegistry } from "../../src/plugin-host/editing-actions";
import { uiProvider, type UiPorts } from "../../src/plugin-host/ui";
import { imageActions } from "../../src/plugins/images/actions";

const io = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/image-import", async (original) => ({
  ...(await original<typeof ImageImport>()),
  saveImageAttachment: io.save,
}));
const { InkSurface } = await import("../../src/view/ink-surface");
const { InkView } = await import("../../src/view/ink-view");

describe("image editing host integration", () => {
  it("matches every original image menu field and binds actions to selection identity", async () => {
    const registry = new EditingActionsRegistry();
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "demo",
            name: "Demo",
            version: "1.0.0",
            api: "^0.2.0",
            capabilities: ["ui"],
          },
          create: () => ({
            activate(context) {
              context
                .service("ui")
                .editingActions({ id: "demo/image", kind: "image", actions: imageActions });
            },
          }),
        },
      ],
      services: { ui: uiProvider({ editingActions: registry } as unknown as UiPorts) },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    const doc = emptyDocument();
    doc.pages[0]!.images.push({ id: "i1", x: 1, y: 2, w: 30, h: 40, path: "decoy.png" });
    const second = blankPage(doc.pages[0]!.id);
    doc.pages.push(second);
    const image = { id: "i1", x: 1, y: 2, w: 30, h: 40, path: "photo.png", opacity: 0.5 };
    second.images.push(image, { id: "i2", x: 2, y: 3, w: 30, h: 40, path: "other.png" });
    const sel = { pageId: second.id, image };
    const crop = vi.fn();
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      imageSel: sel,
      imagesShown: true,
      pageLayout: { boxes: [{ index: 0 }, { index: 1 }] },
      startCrop: crop,
      callbacks: { editingActions: registry.actions.bind(registry, "view") },
    });
    const metadata = (actions: Array<Record<string, unknown>>) =>
      actions.map(({ run: _run, operation: _operation, ...rest }) =>
        Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)),
      );
    const actions = surface.imageActions(sel);
    expect(surface.liveImageSelection()).toBe(sel);
    expect(surface.boxForImage(image).index).toBe(1);
    expect(metadata(actions)).toMatchInlineSnapshot(`
      [
        {
          "bar": true,
          "group": "crop",
          "icon": "crop",
          "id": "crop",
          "label": "Crop",
          "menu": "none",
        },
        {
          "bar": true,
          "group": "edit",
          "icon": "scissors",
          "id": "cut",
          "label": "Cut",
          "menu": "tile",
        },
        {
          "group": "edit",
          "icon": "copy",
          "id": "copy",
          "label": "Copy",
          "menu": "tile",
        },
        {
          "bar": true,
          "group": "edit",
          "icon": "copy-plus",
          "id": "duplicate",
          "label": "Duplicate",
          "menu": "tile",
        },
        {
          "enabled": false,
          "group": "edit",
          "icon": "clipboard-paste",
          "id": "paste",
          "label": "Paste",
          "menu": "tile",
        },
        {
          "enabled": true,
          "group": "arrange",
          "icon": "bring-to-front",
          "id": "front",
          "label": "Bring to front",
          "segment": "Arrange",
        },
        {
          "enabled": false,
          "group": "arrange",
          "icon": "send-to-back",
          "id": "back",
          "label": "Send to back",
          "segment": "Arrange",
        },
        {
          "group": "edit",
          "icon": "lock",
          "id": "lock",
          "label": "Lock image",
        },
        {
          "group": "crop-image",
          "icon": "crop",
          "id": "crop-image",
          "label": "Crop image",
        },
        {
          "group": "arrange",
          "icon": "flip-horizontal-2",
          "id": "flip-x",
          "label": "Flip horizontal",
          "segment": "Flip",
        },
        {
          "group": "arrange",
          "icon": "flip-vertical-2",
          "id": "flip-y",
          "label": "Flip vertical",
          "segment": "Flip",
        },
        {
          "checked": false,
          "group": "opacity",
          "icon": "layers",
          "id": "in-front",
          "label": "In front of ink",
        },
        {
          "checked": false,
          "group": "opacity",
          "icon": "circle",
          "id": "opacity-1",
          "label": "100 %",
          "segment": "Opacity",
          "showLabel": true,
        },
        {
          "checked": false,
          "group": "opacity",
          "icon": "circle-dashed",
          "id": "opacity-0.75",
          "label": "75 %",
          "segment": "Opacity",
          "showLabel": true,
        },
        {
          "checked": true,
          "group": "opacity",
          "icon": "circle-dashed",
          "id": "opacity-0.5",
          "label": "50 %",
          "segment": "Opacity",
          "showLabel": true,
        },
        {
          "checked": false,
          "group": "opacity",
          "icon": "circle-dashed",
          "id": "opacity-0.25",
          "label": "25 %",
          "segment": "Opacity",
          "showLabel": true,
        },
        {
          "bar": true,
          "destructive": true,
          "group": "edit",
          "icon": "trash-2",
          "id": "delete",
          "label": "Delete",
          "menuGroup": "delete",
        },
      ]
    `);
    expect(actions.find((action: { id: string }) => action.id === "front")?.enabled).toBe(true);
    actions[0].run();
    expect(crop).toHaveBeenCalledOnce();
    surface.imageSel = null;
    actions[0].run();
    expect(crop).toHaveBeenCalledOnce();
    surface.imageSel = sel;
    await host.disable("demo");
    expect(surface.imageActions(sel)).toEqual([]);
    actions[0].run();
    expect(crop).toHaveBeenCalledOnce();
    expect(second.images).toContain(image);
    await host.dispose();
  });

  it("refreshes image actions after each edit so repeated adjustments work", async () => {
    const registry = new EditingActionsRegistry();
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "demo",
            name: "Demo",
            version: "1.0.0",
            api: "^0.2.0",
            capabilities: ["ui"],
          },
          create: () => ({
            activate(context) {
              context
                .service("ui")
                .editingActions({ id: "demo/image", kind: "image", actions: imageActions });
            },
          }),
        },
      ],
      services: { ui: uiProvider({ editingActions: registry } as unknown as UiPorts) },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    const doc = emptyDocument();
    const image: {
      id: string;
      x: number;
      y: number;
      w: number;
      h: number;
      path: string;
      opacity?: number;
    } = { id: "i1", x: 1, y: 2, w: 30, h: 40, path: "photo.png" };
    doc.pages[0]!.images.push(image);
    const sel = { pageId: doc.pages[0]!.id, image };
    let revision = 0;
    let actions: ReturnType<typeof registry.actions> = [];
    const surface = Object.assign(Object.create(InkSurface.prototype), {
      doc,
      imageSel: sel,
      imagesShown: true,
      history: new History(),
      boxForPage: () => null,
      boxForImage: () => null,
      renderDry: () => {},
      changed: () => {
        revision++;
      },
      callbacks: {
        isLocked: () => false,
        editingActions: (
          state: Parameters<typeof registry.actions>[1],
          operations: Parameters<typeof registry.actions>[2],
          current: () => boolean,
        ) => {
          const expected = revision;
          return registry.actions(
            "view",
            state,
            operations,
            () => revision === expected && current(),
          );
        },
      },
      syncActionBar: () => {
        actions = surface.imageActions(sel);
      },
    });
    surface.syncActionBar();
    actions!.find((action) => action.id === "opacity-0.75")!.run!();
    expect(image.opacity).toBe(0.75);
    actions!.find((action) => action.id === "opacity-0.5")!.run!();
    expect(image.opacity).toBe(0.5);
    await host.dispose();
  });

  it("inserts scans in one exact undo step and never changes the source bytes", async () => {
    const doc = emptyDocument();
    const before = JSON.stringify(doc);
    const history = new History();
    const surface = {
      document: doc,
      currentPage: 0,
      applyCommand: (command: Command) => history.push(doc, command),
      goToPage: vi.fn(),
      selectImage: vi.fn(),
    };
    const view = Object.assign(Object.create(InkView.prototype), {
      surface,
      file: { path: "test.notebook.md" },
      isProtected: () => false,
      attachmentFolder: () => "attachments",
      requestSave: vi.fn(),
    });
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const item = { kind: "image", bytes, mime: "image/png", ext: "png", width: 100, height: 200 };
    io.save.mockResolvedValue({ path: "attachments/scan.png" });
    expect(await view.insertScans([item])).toBe(true);
    expect(new Uint8Array(bytes)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(doc.pages).toHaveLength(2);
    history.undo(doc);
    expect(JSON.stringify(doc)).toBe(before);
    history.redo(doc);
    expect(doc.pages[1]!.images[0]!.path).toBe("attachments/scan.png");
  });

  it("refuses a late scan save after its document/plugin lifetime ends", async () => {
    const doc = emptyDocument();
    const before = JSON.stringify(doc);
    const apply = vi.fn();
    let current = true;
    const view = Object.assign(Object.create(InkView.prototype), {
      surface: { document: doc, currentPage: 0, applyCommand: apply },
      file: { path: "test.notebook.md" },
      isProtected: () => false,
      attachmentFolder: () => "attachments",
    });
    io.save.mockImplementationOnce(async () => {
      current = false;
      return { path: "attachments/retained.png" };
    });
    const item = {
      kind: "image",
      bytes: new ArrayBuffer(1),
      mime: "image/png",
      ext: "png",
      width: 100,
      height: 200,
    };
    expect(await view.insertScans([item], undefined, () => current)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    expect(JSON.stringify(doc)).toBe(before);
    expect(item).toHaveProperty("savedPath", "attachments/retained.png");
  });
});
