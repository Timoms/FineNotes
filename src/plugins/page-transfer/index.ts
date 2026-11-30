import { isPluginHostError, type PluginDefinition } from "../../sdk";

/** The sidebar's cross-notebook page transfer, with host-owned file writes. */
export function pageTransferPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "page-transfer",
      name: "Page transfer",
      category: "Pages",
      icon: "files",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["document", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const document = context.service("document");
        const ui = context.service("ui");
        ui.pageSelectionAction({
          id: "page-transfer/move-to",
          slot: "move-to",
          run: (view, pages) => {
            try {
              document.choosePageTransfer(
                view,
                pages.map((page) => page.id),
              );
            } catch (error) {
              if (
                !isPluginHostError(error) ||
                !["ReadOnly", "InvalidInput", "Unsupported"].includes(error.code)
              )
                throw error;
              ui.notice(error.message);
            }
          },
        });
      },
    }),
  };
}
