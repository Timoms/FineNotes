import { describe, expect, it } from "vitest";
import { PageSelectionRegistry } from "../../src/plugin-host/page-selection";
import { PluginHost } from "../../src/plugin-host/host";
import { documentProvider, type DocumentPorts } from "../../src/plugin-host/document";
import { uiProvider, type UiPorts } from "../../src/plugin-host/ui";
import { type PageSnapshot, type PluginDefinition } from "../../src/sdk";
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
        api: "^0.1.0",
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
    expect(notices).toEqual(["FineNotes: the selected pages have changed."]);
    await host.disable("demo");
    expect(registry.has("move-to")).toBe(false);
    expect(registry.run("move-to", "view-1", [0])).toBe(false);
    expect(host.liveResourceCount()).toBe(0);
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
