import type { PluginDefinition } from "../../sdk";
import { imageActions } from "./actions";

export function imagesPlugin(): PluginDefinition {
  return {
    settings: {
      scope: "global",
      open: ({ preferences }) => {
        if (!preferences) throw new Error("Image preferences are unavailable");
        return [
          {
            kind: "text",
            id: "folder",
            label: "Folder for pictures and PDFs",
            hint: "Inserted, pasted, scanned and generated pictures, and imported PDFs. For notebooks without their own folder; leave empty for Obsidian's attachment folder.",
            read: () => preferences.get("imagesFolder"),
            change: (value) =>
              preferences.set(
                "imagesFolder",
                value
                  .trim()
                  .replace(/\\/g, "/")
                  .replace(/^\/+|\/+$/g, ""),
              ),
          },
        ];
      },
    },
    manifest: {
      id: "images",
      name: "Images and scans",
      category: "Content",
      icon: "image",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui", "content", "commands", "preferences"],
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
