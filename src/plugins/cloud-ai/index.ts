import { AUTO_TRANSCRIPTION_IDLE_MS, type PluginDefinition } from "../../sdk";

export function cloudAiPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "cloud-ai",
      name: "Cloud AI",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["cloudAi", "commands", "document"],
    },
    create: () => ({
      activate(context) {
        const cloud = context.service("cloudAi");
        const document = context.service("document");
        context.service("commands").register({
          id: "cloud-ai/generate-image",
          label: "Generate an image with AI",
          available: (view) => view !== null,
          run: (view) => {
            if (!view) return;
            const job = cloud.image(view);
            if (!job?.current) return;
            job.show(async (prompt, aspect) => {
              if (!job.current) return false;
              job.configure(aspect);
              if (!(await job.confirm()) || !job.current) return false;
              const picture = await job.generate(prompt, aspect);
              if (!job.current) return false;
              await job.place(picture, prompt);
              return job.current;
            });
          },
        });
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
