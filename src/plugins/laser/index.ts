import type { PluginDefinition } from "../../sdk";

/** The laser's trail and input remain host-owned and are never saved. */
export function laserPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "laser",
      name: "Laser pointer",
      category: "Drawing",
      icon: "pointer",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["nativeTools", "ui"],
    },
    create: () => ({
      activate: (context) => {
        const tools = context.service("nativeTools");
        context.onView((view) => tools.own(view, "laser"));
        context.service("ui").toolbar({
          id: "laser/button",
          legacyToolbarId: "laser",
          label: "Laser pointer (L)",
          optionsTitle: "Laser tools",
          icon: "pointer",
          showCaret: false,
          action: {
            selectable: {
              active: (view) => tools.active(view, "laser"),
              activate: (view) => tools.select(view, "laser"),
              options: () => [
                {
                  kind: "note",
                  id: "description",
                  text: "Laser pointer (L): its trail fades and is never saved",
                  icon: "pointer",
                  tone: "danger",
                },
              ],
            },
          },
        });
      },
    }),
  };
}
