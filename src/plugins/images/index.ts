import type { PluginDefinition } from "../../sdk";
import { imageActions } from "./actions";

export function imagesPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "images",
      name: "Images and scans",
      category: "Content",
      icon: "image",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui", "content", "commands"],
    },
    create: () => ({
      activate(context) {
        context.service("commands").register({
          id: "images/scan",
          label: "Scan document into this notebook",
          legacyObsidianId: "scan-document",
          available: (view) => view !== null,
          run: (view) => {
            if (view) context.service("content").openScanner(view);
          },
        });
        context
          .service("ui")
          .editingActions({ id: "images/actions", kind: "image", actions: imageActions });
      },
    }),
  };
}
