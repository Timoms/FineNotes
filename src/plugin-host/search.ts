import { hasTranscripts, queryTerms, searchPages, type PageText } from "../search/notebook-search";
import { PluginHostError } from "../sdk/errors";
import type { SearchDialog, SearchService } from "../sdk/search";
import type { Disposable, ViewHandle } from "../sdk/types";
import type { PluginSession } from "./host";

export interface SearchPorts {
  revision(view: ViewHandle): number | null;
  index(view: ViewHandle): Promise<PageText[]>;
  show(view: ViewHandle, pageIndex: number, query: string, current: () => boolean): Promise<void>;
  dialog(view: ViewHandle, options: SearchDialog, closed: () => void): Disposable;
}

export function searchProvider(ports: SearchPorts): (session: PluginSession) => SearchService {
  return (session) => ({
    viewLifetime: (view) => session.viewResources(view),
    async index(view) {
      const revision = ports.revision(view.id);
      if (!session.isCurrent(view) || revision === null) return null;
      const current = () => session.isCurrent(view) && ports.revision(view.id) === revision;
      const pages = await ports.index(view.id);
      if (!current()) return null;
      return {
        hasTranscripts: hasTranscripts(pages),
        get current() {
          return current();
        },
        find: (query) => (current() ? searchPages(pages, query) : []),
        hasTerms: (query) => current() && queryTerms(query).length > 0,
        show: async (pageIndex, query) => {
          if (
            current() &&
            Number.isInteger(pageIndex) &&
            pages.some((page) => page.pageIndex === pageIndex)
          )
            await ports.show(view.id, pageIndex, query, current);
        },
      };
    },
    dialog(view, options) {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      let owned: Disposable | null = null;
      let closed = false;
      const dialog = ports.dialog(view.id, options, () => {
        closed = true;
        owned?.dispose();
      });
      if (closed) {
        dialog.dispose();
        return { dispose() {} };
      }
      owned = view.resources.add(dialog);
      return owned;
    },
  });
}
