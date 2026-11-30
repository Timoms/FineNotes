import type { PluginDefinition } from "../../sdk";

export function searchPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "search",
      name: "Notebook search",
      category: "Recognition and AI",
      icon: "search",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["commands", "search"],
    },
    create: () => ({
      activate(context) {
        const search = context.service("search");
        const queries = new Map<string, string>();
        const tracked = new Set<string>();
        context.service("commands").register({
          id: "search/open",
          legacyObsidianId: "search-notebook",
          label: "Search this notebook…",
          available: (view) => view !== null,
          run: async (view) => {
            if (!view) return;
            if (!tracked.has(view.id)) {
              tracked.add(view.id);
              search.viewLifetime(view).add({
                dispose: () => {
                  queries.delete(view.id);
                  tracked.delete(view.id);
                },
              });
            }
            const index = await search.index(view);
            if (!index?.current) return;
            search.dialog(view, {
              initial: queries.get(view.id) ?? "",
              hasTranscripts: index.hasTranscripts,
              find(query) {
                if (index.current) queries.set(view.id, query);
                return { hits: index.find(query), hasTerms: index.hasTerms(query) };
              },
              choose(pageIndex, query) {
                if (index.current) void index.show(pageIndex, query);
              },
            });
          },
        });
      },
    }),
  };
}
