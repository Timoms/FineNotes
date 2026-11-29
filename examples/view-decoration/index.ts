import type { PluginDefinition } from "../../src/sdk";

/** A local-build example: one screen-only label per open notebook view. */
export function viewDecorationExample(): PluginDefinition {
  return {
    manifest: {
      id: "view-decoration-example",
      name: "View decoration example",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["decorations"],
    },
    create: () => ({
      activate(context) {
        const decorations = context.service("decorations");
        context.onView((view) => {
          decorations.add(view, {
            paint: (page) => [
              {
                kind: "text",
                at: { x: page.widthMm / 2, y: 10 },
                text: "Example",
                fontSize: 4,
                color: "#555555",
              },
            ],
          });
        });
      },
    }),
  };
}
