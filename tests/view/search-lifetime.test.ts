import { describe, expect, it, vi } from "vitest";

const modal = vi.hoisted(() => ({
  open: vi.fn(),
  host: null as null | { onQuery(query: string): void; goTo(index: number, query: string): void },
}));
vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/view/search-modal", () => ({
  NotebookSearchModal: class {
    constructor(_app: unknown, host: typeof modal.host) {
      modal.host = host;
    }
    open() {
      modal.open();
    }
  },
}));
const { InkView } = await import("../../src/view/ink-view");

describe("notebook search lifetime", () => {
  it("refuses a pending search and retained results after the document changes", async () => {
    let finish!: (pages: never[]) => void;
    const pending = new Promise<never[]>((resolve) => (finish = resolve));
    const view = Object.assign(Object.create(InkView.prototype), {
      file: {},
      surface: {},
      pluginDocumentEpoch: 0,
      pluginRevision: 0,
      notebookTextIndex: () => pending,
      showSearchHits: vi.fn(),
      lastSearch: "old",
    });
    modal.open.mockClear();
    const opening = view.openSearch();
    view.pluginDocumentEpoch++;
    finish([]);
    await opening;
    expect(modal.open).not.toHaveBeenCalled();

    view.notebookTextIndex = async () => [];
    await view.openSearch();
    expect(modal.open).toHaveBeenCalledOnce();
    view.pluginRevision++;
    modal.host!.onQuery("stale");
    modal.host!.goTo(0, "stale");
    expect(view.lastSearch).toBe("old");
    expect(view.showSearchHits).not.toHaveBeenCalled();
  });
});
