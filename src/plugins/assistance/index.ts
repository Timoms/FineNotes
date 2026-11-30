import type { PluginDefinition } from "../../sdk";

export function assistancePlugin(): PluginDefinition {
  return {
    manifest: {
      id: "assistance",
      name: "Assistance",
      category: "Utilities",
      icon: "help-circle",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["ui", "assistance"],
    },
    create: () => ({
      activate: (context) => {
        const assistance = context.service("assistance");
        context.service("ui").toolbar({
          id: "assistance/button",
          legacyToolbarId: "ai",
          label: "AI",
          icon: "sparkles",
          hideInPractice: true,
          showCaret: false,
          action: {
            menu: (view) => {
              const state = assistance.read(view);
              return [
                {
                  kind: "menu-list",
                  id: "actions",
                  label: "AI",
                  groups: [
                    {
                      label: "Handwriting · on this device",
                      badge: "Beta",
                      items: state.items.filter((item) => item.section === "device"),
                    },
                    {
                      label: "With your own AI key",
                      folded: state.keyFolded,
                      description: "Transcribe, ask about pages and make images. Needs an API key.",
                      items: state.items.filter((item) => item.section !== "device"),
                    },
                  ].filter((group) => group.items.length > 0),
                  run: (id) => assistance.run(view, id),
                  toggle: (id, on) => assistance.toggle(view, id, on),
                },
              ];
            },
          },
        });
      },
    }),
  };
}
