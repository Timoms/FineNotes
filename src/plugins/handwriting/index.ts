import type { PluginDefinition } from "../../sdk";

export function handwritingPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "handwriting",
      name: "Handwriting",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["commands", "handwriting"],
    },
    create: () => ({
      activate(context) {
        const handwriting = context.service("handwriting");
        const commands = context.service("commands");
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
