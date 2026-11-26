import { describe, expect, it } from "vitest";
import {
  DocumentEventRegistry,
  documentProvider,
  type DocumentPorts,
} from "../../src/plugin-host/document";
import { PluginHost } from "../../src/plugin-host/host";
import { type DocumentEvent, type DocumentService, type ViewContext } from "../../src/sdk";

describe("M7 document contract", () => {
  it("copies snapshots, rejects stale generations, and releases subscriptions on disable", async () => {
    const events = new DocumentEventRegistry();
    const seen: DocumentEvent[] = [];
    const page = {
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
    const details = {
      version: 1 as const,
      page,
      geometry: { width: 800, height: 1200 },
      cover: false,
      strokes: 0,
      images: 0,
      tables: 0,
      graphs: 0,
      comments: 0,
      sections: [],
      textBoxes: [],
    };
    let service: DocumentService;
    let view: ViewContext;
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "reader",
            name: "Reader",
            version: "1.0.0",
            api: "^0.1.0",
            capabilities: ["document"],
          },
          create: () => ({
            activate(context) {
              service = context.service("document");
              context.onView((bound) => {
                view = bound;
                service.subscribe(bound, (event) => seen.push(event));
              });
            },
          }),
        },
      ],
      services: {
        document: documentProvider({
          currentPage: () => page,
          snapshot: () => ({ version: 1, revision: 2, pages: [page] }),
          inspectPage: () => details,
          subscribe: (id: string, epoch: number, listener: (event: DocumentEvent) => void) =>
            events.subscribe(id, epoch, listener),
        } as unknown as DocumentPorts),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view-1", "document-1");
    await host.start();
    const snapshot = service!.snapshot(view!);
    (snapshot.pages[0] as { id: string }).id = "changed";
    expect(page.id).toBe("page-1");
    expect(service!.page(view!, "page-1").id).toBe("page-1");
    const inspected = service!.inspectPage(view!, "page-1");
    (inspected.geometry as { width: number }).width = 1;
    expect(details.geometry.width).toBe(800);
    expect(() => service!.page(view!, "missing")).toThrowError(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    events.publish("view-1", 0, {
      version: 1,
      kind: "document.changed",
      revision: 3,
      pages: ["page-1"],
      cause: "edit",
    });
    expect(seen).toHaveLength(1);
    const oldView = view!;
    host.changeViewDocument("view-1", "document-2");
    expect(() => service!.snapshot(oldView)).toThrowError(
      expect.objectContaining({ code: "StaleContext" }),
    );
    events.publish("view-1", 0, {
      version: 1,
      kind: "document.changed",
      revision: 4,
      pages: [],
      cause: "edit",
    });
    expect(seen).toHaveLength(1);
    await host.disable("reader");
    events.publish("view-1", 1, {
      version: 1,
      kind: "document.changed",
      revision: 5,
      pages: [],
      cause: "edit",
    });
    expect(seen).toHaveLength(1);
    expect(host.liveResourceCount()).toBe(0);
    await host.dispose();
  });

  it("forwards text replacement through the public document contract and rejects stale views", async () => {
    let service!: DocumentService;
    let view!: ViewContext;
    let received: unknown;
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "editor",
            name: "Editor",
            version: "1.0.0",
            api: "^0.1.0",
            capabilities: ["document"],
          },
          create: () => ({
            activate(context) {
              service = context.service("document");
              context.onView((bound) => {
                view = bound;
              });
            },
          }),
        },
      ],
      services: {
        document: documentProvider({
          commit: (
            _view: string,
            _epoch: number,
            request: Parameters<NonNullable<DocumentPorts["commit"]>>[2],
          ) => {
            received = request;
            return { version: 1, revision: 2, changedPages: ["page"] };
          },
        } as unknown as DocumentPorts),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    const request = {
      label: "Edit text",
      expectedRevision: 1,
      intents: [{ kind: "set-text" as const, page: "page", textBox: "box", text: "Hello" }],
    };
    expect(service.commit(view, request).revision).toBe(2);
    expect(received).toEqual(request);
    const old = view;
    host.changeViewDocument("view", "other");
    expect(() => service.commit(old, request)).toThrowError(
      expect.objectContaining({ code: "StaleContext" }),
    );
    await host.dispose();
  });

  it("keeps edit event order when a listener triggers another event", () => {
    const events = new DocumentEventRegistry();
    const seen: string[] = [];
    events.subscribe("view", 1, (event) => {
      seen.push(event.kind);
      if (event.kind === "document.changed")
        events.publish("view", 1, {
          version: 1,
          kind: "selection.changed",
          revision: 2,
          page: null,
          selected: false,
        });
    });
    events.publishMany("view", 1, [
      { version: 1, kind: "document.changed", revision: 1, pages: [], cause: "edit" },
      { version: 1, kind: "page.added", revision: 1, page: "new", index: 1 },
    ]);
    expect(seen).toEqual(["document.changed", "page.added", "selection.changed"]);
  });
});
