import { AUTO_TRANSCRIPTION_IDLE_MS, type PluginDefinition } from "../../sdk";

export function cloudAiPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "cloud-ai",
      name: "Cloud AI",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["cloudAi", "document"],
    },
    create: () => ({
      activate(context) {
        const cloud = context.service("cloudAi");
        const document = context.service("document");
        context.onView((view) => {
          let timer: number | undefined;
          document.subscribe(view, (event) => {
            if (event.kind !== "document.changed" || event.cause === "reload") return;
            if (timer !== undefined) window.clearTimeout(timer);
            timer = undefined;
            if (cloud.automaticEnabled()) {
              timer = window.setTimeout(() => {
                timer = undefined;
                void cloud.transcribeAutomatically(view);
              }, AUTO_TRANSCRIPTION_IDLE_MS);
            }
          });
          view.resources.add({ dispose: () => window.clearTimeout(timer) });
        });
      },
    }),
  };
}
