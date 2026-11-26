import { PluginHostError } from "../sdk/errors";
import type {
  DocumentEditIntent,
  DocumentEditReceipt,
  DocumentEvent,
  DocumentService,
  DocumentSnapshot,
  Disposable,
  PageHandle,
  PageInspection,
  PageSnapshot,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface DocumentPorts {
  snapshot?(view: ViewHandle, epoch: number): DocumentSnapshot | null;
  inspectPage?(view: ViewHandle, epoch: number, page: PageHandle): PageInspection | null;
  choosePageTransfer?(
    view: ViewHandle,
    epoch: number,
    pages: readonly PageHandle[],
    onClose: () => void,
  ): Disposable | { code: "InvalidInput" | "Unsupported"; message: string };
  editPages?(
    view: ViewHandle,
    epoch: number,
    request: {
      operation: "move-start" | "move-end" | "move-gap" | "duplicate" | "bookmark" | "delete";
      pages: readonly PageHandle[];
      expectedRevision: number;
      gap?: number;
    },
  ):
    | DocumentEditReceipt
    | { code: "ReadOnly" | "InvalidInput" | "Conflict" | "Unsupported"; message: string };
  commit?(
    view: ViewHandle,
    epoch: number,
    request: { label: string; expectedRevision: number; intents: readonly DocumentEditIntent[] },
  ):
    | DocumentEditReceipt
    | { code: "ReadOnly" | "InvalidInput" | "Conflict" | "Unsupported"; message: string };
  undo?(
    view: ViewHandle,
    epoch: number,
  ): { code: "ReadOnly" | "Unsupported"; message: string } | null;
  redo?(
    view: ViewHandle,
    epoch: number,
  ): { code: "ReadOnly" | "Unsupported"; message: string } | null;
  subscribe?(view: ViewHandle, epoch: number, listener: (event: DocumentEvent) => void): Disposable;
  currentPage(view: ViewHandle, epoch: number): PageSnapshot | null;
  furniture?(
    view: ViewHandle,
    epoch: number,
  ): { header?: string; numbers?: "center" | "right" } | null;
  setFurniture?(
    view: ViewHandle,
    epoch: number,
    value: { header?: string; numbers?: "center" | "right" },
  ): boolean;
  setPageBookmark(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    bookmarked: boolean,
  ): { code: "ReadOnly" | "InvalidInput" | "Unsupported"; message: string } | null;
  copyPageLink(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
  ): { code: "InvalidInput"; message: string } | null;
  setPageTab(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    tabbed: boolean,
  ): { code: "ReadOnly" | "InvalidInput" | "Unsupported"; message: string } | null;
  clearPage(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
  ): { code: "ReadOnly" | "InvalidInput"; message: string } | null;
  movePage(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    direction: "up" | "down",
  ): { code: "ReadOnly" | "InvalidInput" | "Unsupported"; message: string } | null;
  duplicatePage(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
  ): { code: "ReadOnly" | "InvalidInput" | "Unsupported"; message: string } | null;
  deletePage(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
  ): { code: "ReadOnly" | "InvalidInput" | "Unsupported"; message: string } | null;
  assertPageEditable(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
  ): { code: "ReadOnly" | "InvalidInput"; message: string } | null;
  setPageTitle(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    title: string | null,
  ): { code: "ReadOnly" | "InvalidInput"; message: string } | null;
  setSectionTitle(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    section: string,
    title: string | null,
  ): { code: "ReadOnly" | "InvalidInput"; message: string } | null;
}

export function documentProvider(
  ports: DocumentPorts,
): (session: PluginSession) => DocumentService {
  return (session) => {
    const checkView = (view: ViewContext): void => {
      if (!session.isCurrent(view)) {
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      }
    };
    return {
      snapshot: (view) => {
        checkView(view);
        const snapshot = ports.snapshot?.(view.id, view.documentEpoch);
        if (!snapshot)
          throw new PluginHostError("Unsupported", session.pluginId, "No notebook in this view");
        return {
          version: 1,
          revision: snapshot.revision,
          pages: snapshot.pages.map((page) => ({ ...page })),
        };
      },
      page: (view, id) => {
        checkView(view);
        if (typeof id !== "string" || !id)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page handle");
        const page = ports
          .snapshot?.(view.id, view.documentEpoch)
          ?.pages.find((candidate) => candidate.id === id);
        if (!page)
          throw new PluginHostError("InvalidInput", session.pluginId, "The page no longer exists");
        return { ...page };
      },
      inspectPage: (view, id) => {
        checkView(view);
        if (typeof id !== "string" || !id)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page handle");
        const details = ports.inspectPage?.(view.id, view.documentEpoch, id);
        if (!details)
          throw new PluginHostError("InvalidInput", session.pluginId, "The page no longer exists");
        return {
          ...details,
          page: { ...details.page },
          geometry: { ...details.geometry },
          sections: details.sections.map((section) => ({ ...section })),
          textBoxes: details.textBoxes.map((box) => ({ ...box })),
        };
      },
      choosePageTransfer: (view, pages) => {
        checkView(view);
        if (
          !Array.isArray(pages) ||
          pages.length === 0 ||
          pages.length > 1000 ||
          pages.some((id) => typeof id !== "string" || !id) ||
          new Set(pages).size !== pages.length
        )
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page selection");
        if (!ports.choosePageTransfer)
          throw new PluginHostError(
            "Unsupported",
            session.pluginId,
            "Page transfer is unavailable",
          );
        let owned: Disposable | null = null;
        const result = ports.choosePageTransfer(view.id, view.documentEpoch, pages, () =>
          owned?.dispose(),
        );
        if ("code" in result)
          throw new PluginHostError(result.code, session.pluginId, result.message);
        owned = view.resources.add(result);
      },
      editPages: (view, request) => {
        checkView(view);
        if (
          !request ||
          !["move-start", "move-end", "move-gap", "duplicate", "bookmark", "delete"].includes(
            request.operation,
          ) ||
          !Array.isArray(request.pages) ||
          request.pages.length === 0 ||
          request.pages.length > 1000 ||
          request.pages.some((id) => typeof id !== "string" || !id) ||
          new Set(request.pages).size !== request.pages.length ||
          !Number.isSafeInteger(request.expectedRevision) ||
          request.expectedRevision < 0 ||
          (request.operation === "move-gap" &&
            (!Number.isSafeInteger(request.gap) || request.gap! < 0))
        )
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page edit");
        if (!ports.editPages)
          throw new PluginHostError("Unsupported", session.pluginId, "Page editing is unavailable");
        const result = ports.editPages(view.id, view.documentEpoch, request);
        if ("code" in result)
          throw new PluginHostError(result.code, session.pluginId, result.message);
        return { ...result, changedPages: [...result.changedPages] };
      },
      commit: (view, request) => {
        checkView(view);
        if (
          !request ||
          typeof request.label !== "string" ||
          !request.label.trim() ||
          request.label.length > 100 ||
          !Number.isSafeInteger(request.expectedRevision) ||
          request.expectedRevision < 0 ||
          !Array.isArray(request.intents) ||
          request.intents.length < 1 ||
          request.intents.length > 100
        )
          throw new PluginHostError(
            "InvalidInput",
            session.pluginId,
            "Invalid document edit request",
          );
        if (!ports.commit)
          throw new PluginHostError(
            "Unsupported",
            session.pluginId,
            "Document editing is unavailable",
          );
        const result = ports.commit(view.id, view.documentEpoch, request);
        if ("code" in result)
          throw new PluginHostError(result.code, session.pluginId, result.message);
        return { ...result, changedPages: [...result.changedPages] };
      },
      undo: (view) => {
        checkView(view);
        const error =
          ports.undo?.(view.id, view.documentEpoch) ??
          (!ports.undo ? { code: "Unsupported" as const, message: "Undo is unavailable" } : null);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      redo: (view) => {
        checkView(view);
        const error =
          ports.redo?.(view.id, view.documentEpoch) ??
          (!ports.redo ? { code: "Unsupported" as const, message: "Redo is unavailable" } : null);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      subscribe: (view, listener) => {
        checkView(view);
        if (typeof listener !== "function")
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid document listener");
        if (!ports.subscribe)
          throw new PluginHostError(
            "Unsupported",
            session.pluginId,
            "Document events are unavailable",
          );
        const guarded = session.guard((event: DocumentEvent) => {
          if (session.isCurrent(view)) listener(event);
        });
        return view.resources.add(
          ports.subscribe(view.id, view.documentEpoch, (event) => void guarded(event)),
        );
      },
      furniture: (view) => {
        checkView(view);
        const value = ports.furniture?.(view.id, view.documentEpoch);
        if (!value)
          throw new PluginHostError(
            "Unsupported",
            session.pluginId,
            "No notebook furniture in this view",
          );
        return { ...value };
      },
      setFurniture: (view, value) => {
        checkView(view);
        if (
          !value ||
          typeof value !== "object" ||
          (value.header !== undefined && typeof value.header !== "string") ||
          (value.numbers !== undefined && value.numbers !== "center" && value.numbers !== "right")
        )
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid notebook furniture");
        if (!ports.setFurniture)
          throw new PluginHostError(
            "Unsupported",
            session.pluginId,
            "Notebook furniture cannot be edited",
          );
        if (!ports.setFurniture(view.id, view.documentEpoch, { ...value }))
          throw new PluginHostError(
            "Unsupported",
            session.pluginId,
            "Notebook furniture cannot be edited now",
          );
      },
      currentPage: (view) => {
        checkView(view);
        const page = ports.currentPage(view.id, view.documentEpoch);
        return page && { ...page };
      },
      setPageBookmark: (view, page, bookmarked) => {
        checkView(view);
        if (typeof page !== "string" || !page || typeof bookmarked !== "boolean") {
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page bookmark");
        }
        const error = ports.setPageBookmark(view.id, view.documentEpoch, page, bookmarked);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      copyPageLink: (view, page) => {
        checkView(view);
        if (typeof page !== "string" || !page)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page");
        const error = ports.copyPageLink(view.id, view.documentEpoch, page);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      setPageTab: (view, page, tabbed) => {
        checkView(view);
        if (typeof page !== "string" || !page || typeof tabbed !== "boolean")
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page tab");
        const error = ports.setPageTab(view.id, view.documentEpoch, page, tabbed);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      clearPage: (view, page) => {
        checkView(view);
        if (typeof page !== "string" || !page)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page");
        const error = ports.clearPage(view.id, view.documentEpoch, page);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      movePage: (view, page, direction) => {
        checkView(view);
        if (typeof page !== "string" || !page || (direction !== "up" && direction !== "down"))
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page move");
        const error = ports.movePage(view.id, view.documentEpoch, page, direction);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      duplicatePage: (view, page) => {
        checkView(view);
        if (typeof page !== "string" || !page)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page");
        const error = ports.duplicatePage(view.id, view.documentEpoch, page);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      deletePage: (view, page) => {
        checkView(view);
        if (typeof page !== "string" || !page)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page");
        const error = ports.deletePage(view.id, view.documentEpoch, page);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      assertPageEditable: (view, page) => {
        checkView(view);
        if (typeof page !== "string" || !page)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page");
        const error = ports.assertPageEditable(view.id, view.documentEpoch, page);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      setPageTitle: (view, page, title) => {
        checkView(view);
        if (typeof page !== "string" || !page || (title !== null && typeof title !== "string"))
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page title");
        const error = ports.setPageTitle(view.id, view.documentEpoch, page, title);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
      setSectionTitle: (view, page, section, title) => {
        checkView(view);
        if (
          typeof page !== "string" ||
          !page ||
          typeof section !== "string" ||
          !section ||
          (title !== null && typeof title !== "string")
        )
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid section title");
        const error = ports.setSectionTitle(view.id, view.documentEpoch, page, section, title);
        if (error) throw new PluginHostError(error.code, session.pluginId, error.message);
      },
    };
  };
}

/** Post-commit observations; one failing plugin listener cannot stop another. */
export class DocumentEventRegistry {
  private readonly listeners = new Map<
    ViewHandle,
    Set<{ epoch: number; listener: (event: DocumentEvent) => void }>
  >();
  private readonly pending: { view: ViewHandle; epoch: number; event: DocumentEvent }[] = [];
  private dispatching = false;

  subscribe(view: ViewHandle, epoch: number, listener: (event: DocumentEvent) => void): Disposable {
    const entries = this.listeners.get(view) ?? new Set();
    this.listeners.set(view, entries);
    const entry = { epoch, listener };
    entries.add(entry);
    return {
      dispose: () => {
        entries.delete(entry);
        if (entries.size === 0) this.listeners.delete(view);
      },
    };
  }

  publish(view: ViewHandle, epoch: number, event: DocumentEvent): void {
    this.publishMany(view, epoch, [event]);
  }

  publishMany(view: ViewHandle, epoch: number, events: readonly DocumentEvent[]): void {
    this.pending.push(...events.map((event) => ({ view, epoch, event })));
    if (this.dispatching) return;
    this.dispatching = true;
    try {
      while (this.pending.length > 0) {
        const next = this.pending.shift()!;
        for (const entry of [...(this.listeners.get(next.view) ?? [])]) {
          if (entry.epoch === next.epoch)
            entry.listener(
              "pages" in next.event
                ? { ...next.event, pages: [...next.event.pages] }
                : { ...next.event },
            );
        }
      }
    } finally {
      this.dispatching = false;
    }
  }
}
