import { describe, expect, it, vi } from "vitest";
import { PageSelectionRegistry } from "../../src/plugin-host/page-selection";
import { PluginHost } from "../../src/plugin-host/host";
import { documentProvider, type DocumentPorts } from "../../src/plugin-host/document";
import { ToolbarRegistry, uiProvider, type UiPorts } from "../../src/plugin-host/ui";
import { type PageSnapshot, type PluginDefinition } from "../../src/sdk";
import { pageOrderPlugin } from "../../src/plugins/page-order";
import { pageStructurePlugin } from "../../src/plugins/page-structure";
import { type UiService, type ViewContext } from "../../src/sdk";
import { pageTransferPlugin } from "../../src/plugins/page-transfer";

const page: PageSnapshot = {
  id: "page-1",
  index: 0,
  count: 1,
  bookmarked: false,
  tabbed: false,
  canBookmark: true,
  canTab: true,
  canReorder: false,
  canDuplicate: false,
};

describe("SDK page selection actions", () => {
  it("resolves current page handles and revokes a disabled plugin's action", async () => {
    const seen: string[][] = [];
    const notices: string[] = [];
    const registry = new PageSelectionRegistry(
      (_view, epoch, index) => (epoch === 0 && index === 0 ? { ...page } : null),
      (message) => notices.push(message),
    );
    const definition: PluginDefinition = {
      manifest: {
        id: "demo",
        name: "Demo",
        version: "1.0.0",
        api: "^0.2.0",
        capabilities: ["ui"],
      },
      create: () => ({
        activate(context) {
          context.service("ui").pageSelectionAction({
            id: "demo/move-to",
            slot: "move-to",
            run: (_view, pages) => {
              seen.push(pages.map((item) => item.id));
            },
          });
        },
      }),
    };
    const host = new PluginHost({
      definitions: [definition],
      services: {
        ui: uiProvider({ pageSelection: registry, notice: () => undefined } as unknown as UiPorts),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view-1", "document-1");
    await host.start();
    expect(registry.run("move-to", "view-1", [0])).toBe(true);
    expect(seen).toEqual([["page-1"]]);
    expect(registry.run("move-to", "view-1", [1])).toBe(true);
    expect(notices).toEqual(["FolioWorks: the selected pages have changed."]);
    await host.disable("demo");
    expect(registry.has("move-to")).toBe(false);
    expect(registry.run("move-to", "view-1", [0])).toBe(false);
    expect(host.liveResourceCount()).toBe(0);
    await host.dispose();
  });

  it("routes drag and selection moves through revision-checked edits and revokes both", async () => {
    const edits = vi.fn(() => ({ version: 1, revision: 8, changedPages: [page.id] }));
    const registry = new PageSelectionRegistry(
      () => ({ ...page }),
      () => undefined,
    );
    const host = new PluginHost({
      definitions: [pageOrderPlugin()],
      services: {
        ui: uiProvider({
          toolbar: new ToolbarRegistry(),
          pageSelection: registry,
          pageActions: { register: () => ({ dispose() {} }) },
          notice: () => undefined,
        } as unknown as UiPorts),
        document: documentProvider({
          snapshot: () => ({ version: 1, revision: 7, pages: [page] }),
          editPages: edits,
        } as unknown as DocumentPorts),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    registry.run("move-gap", "view", [0], 1);
    expect(edits).toHaveBeenLastCalledWith("view", 0, {
      operation: "move-gap",
      pages: [page.id],
      gap: 1,
      expectedRevision: 7,
    });
    registry.run("move-end", "view", [0]);
    expect(edits).toHaveBeenLastCalledWith("view", 0, {
      operation: "move-end",
      pages: [page.id],
      expectedRevision: 7,
    });
    await host.disable("page-order");
    expect(registry.run("move-gap", "view", [0], 0)).toBe(false);
    expect(registry.run("move-end", "view", [0])).toBe(false);
    expect(host.liveResourceCount()).toBe(0);
    await host.dispose();
  });

  it("cancels a pending page deletion when its plugin stops", async () => {
    const edits = vi.fn();
    const registry = new PageSelectionRegistry(
      () => ({ ...page }),
      () => undefined,
    );
    const close = vi.fn();
    let answer!: (yes: boolean) => void;
    const host = new PluginHost({
      definitions: [pageStructurePlugin()],
      services: {
        ui: uiProvider({
          toolbar: new ToolbarRegistry(),
          pageSelection: registry,
          pageActions: { register: () => ({ dispose() {} }) },
          confirm: () => ({
            answer: new Promise<boolean>((resolve) => {
              answer = resolve;
            }),
            dispose: () => {
              close();
              answer(false);
            },
          }),
        } as unknown as UiPorts),
        document: documentProvider({
          snapshot: () => ({ version: 1, revision: 7, pages: [page] }),
          editPages: edits,
        } as unknown as DocumentPorts),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    registry.run("delete", "view", [0]);
    await host.disable("page-structure");
    await Promise.resolve();
    expect(close).toHaveBeenCalledOnce();
    expect(edits).not.toHaveBeenCalled();
    expect(host.liveResourceCount()).toBe(0);
    await host.dispose();
  });

  it("a confirmation from a replaced document cannot approve an edit", async () => {
    let ui!: UiService;
    let view!: ViewContext;
    let answer!: (yes: boolean) => void;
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
              ui = context.service("ui");
              context.onView((bound) => {
                view = bound;
              });
            },
          }),
        },
      ],
      services: {
        ui: uiProvider({
          confirm: () => ({
            answer: new Promise<boolean>((resolve) => {
              answer = resolve;
            }),
            dispose() {},
          }),
        } as unknown as UiPorts),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    const pending = ui.confirm(view, { title: "Delete?", message: "Remove pages", cta: "Delete" });
    answer(true);
    host.changeViewDocument("view", "other");
    expect(await pending).toBe(false);
    await host.dispose();
  });

  it("opens the host transfer picker and closes it when the plugin stops", async () => {
    const seen: string[][] = [];
    let closed = 0;
    const picker: { onClose: () => void } = { onClose: () => undefined };
    const registry = new PageSelectionRegistry(
      () => ({ ...page }),
      () => undefined,
    );
    const host = new PluginHost({
      definitions: [pageTransferPlugin()],
      services: {
        ui: uiProvider({ pageSelection: registry, notice: () => undefined } as unknown as UiPorts),
        document: documentProvider({
          choosePageTransfer: (_view, _epoch, pages, done) => {
            seen.push([...pages]);
            picker.onClose = done;
            return {
              dispose: () => {
                closed++;
              },
            };
          },
        } as DocumentPorts),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view-1", "document-1");
    await host.start();
    expect(registry.run("move-to", "view-1", [0])).toBe(true);
    expect(seen).toEqual([["page-1"]]);
    picker.onClose();
    expect(closed).toBe(1);
    expect(registry.run("move-to", "view-1", [0])).toBe(true);
    await host.disable("page-transfer");
    expect(closed).toBe(2);
    expect(host.liveResourceCount()).toBe(0);
    await host.dispose();
  });
});
