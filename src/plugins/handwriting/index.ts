import type { PluginDefinition } from "../../sdk";

export function handwritingPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "handwriting",
      name: "Handwriting",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["commands", "handwriting", "ui"],
    },
    create: () => ({
      activate(context) {
        const handwriting = context.service("handwriting");
        const commands = context.service("commands");
        commands.register({
          id: "handwriting/learn",
          legacyObsidianId: "learn-handwriting",
          label: "Learn my handwriting from the practice files",
          run: () => handwriting.learn(),
        });
        commands.register({
          id: "handwriting/read-page",
          legacyObsidianId: "read-handwriting-on-device",
          label: "Show this page read on this device",
          available: (view) => view !== null && handwriting.enabled(),
          run: async (view) => {
            if (!view) return;
            const page = handwriting.page(view);
            if (!page) {
              context.service("ui").notice("FineNotes: no page to read.");
              return;
            }
            const dialog = handwriting.readingDialog(view, page.pageNumber);
            try {
              dialog.status("Loading the model…");
              const model = await page.model();
              if (!page.current) {
                dialog.dispose();
                return;
              }
              if (!dialog.current) return;
              dialog.status(`Reading page ${page.pageNumber}…`);
              const started = performance.now();
              const reading = await page.read();
              if (page.current && dialog.current)
                dialog.show(model, reading, performance.now() - started);
            } catch (error) {
              if (!page.current) dialog.dispose();
              else if (dialog.current)
                dialog.status(
                  `Could not read the page: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
          },
        });
        commands.register({
          id: "handwriting/practice",
          legacyObsidianId: "write-handwriting-practice",
          label: "Write a handwriting practice set",
          run: async () => {
            const { setCount, writtenSets } = handwriting.practice();
            const counts = Array.from(
              { length: setCount },
              (_, i) => writtenSets.filter((set) => set === i + 1).length,
            );
            const next = counts.indexOf(Math.min(...counts)) + 1;
            await handwriting.createPractice(next);
          },
        });
        commands.register({
          id: "handwriting/symbol-practice",
          legacyObsidianId: "write-handwriting-symbol-practice",
          label: "Write a handwriting symbol sheet",
          run: () => handwriting.createSymbolPractice(),
        });
      },
    }),
  };
}
