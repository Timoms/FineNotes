import type { PluginDefinition } from "../../src/sdk";

/** Copy into a local build and replace the example ID before adding features. */
export function examplePlugin(): PluginDefinition {
  return {
    manifest: {
      id: "example",
      name: "Example feature",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["commands", "ui"],
    },
    create: () => ({
      activate(context) {
        const ui = context.service("ui");
        context.service("commands").register({
          id: "example/hello",
          label: "Show example notice",
          run: () => ui.notice("Hello from the example plugin."),
        });
      },
    }),
  };
}
