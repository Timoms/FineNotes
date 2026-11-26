import { PluginHostError } from "../sdk/errors";
import type { DocumentService, PageHandle, PageSnapshot, ViewContext, ViewHandle } from "../sdk";
import type { PluginSession } from "./host";

export interface DocumentPorts {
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
