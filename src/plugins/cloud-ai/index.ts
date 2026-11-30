import { AUTO_TRANSCRIPTION_IDLE_MS, type PluginDefinition, type ViewContext } from "../../sdk";
import { AskSession } from "./ask-session";
import { runAskTools } from "./ask-tools";

export function cloudAiPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "cloud-ai",
      name: "Cloud AI",
      category: "Recognition and AI",
      icon: "sparkles",
      version: "1.0.0",
      api: "^0.2.0",
      capabilities: ["cloudAi", "commands", "document"],
    },
    create: () => ({
      activate(context) {
        const cloud = context.service("cloudAi");
        const document = context.service("document");
        const transcribe = async (view: ViewContext, automatic: boolean): Promise<void> => {
          const job = await cloud.transcription(view, automatic);
          if (!job?.current) return;
          const cleared: number[] = [];
          const work: number[] = [];
          let unchanged = 0;
          job.pages.forEach((page, index) => {
            if (page.empty) {
              if (page.recorded) cleared.push(index);
            } else if (page.unchanged) unchanged++;
            else work.push(index);
          });
          if (cleared.length) job.clear(cleared);
          if (!work.length) {
            job.empty(cleared.length, unchanged);
            return;
          }
          if (!job.begin()) return;
          let done = 0;
          let failure: { page: number; error: unknown } | null = null;
          try {
            for (const index of work) {
              if (job.cancelled || !job.current) break;
              const page = job.pageNumber(index);
              if (page === null) continue;
              job.progress(page, done, work.length);
              try {
                if (await job.read(index)) done++;
              } catch (error) {
                failure = { page, error };
                break;
              }
            }
          } finally {
            job.finish();
          }
          if (!job.current) return;
          if (failure) job.failure(failure.page, failure.error, done);
          else job.success(done, work.length, unchanged);
        };
        context.service("commands").register({
          id: "cloud-ai/transcribe",
          legacyObsidianId: "recognize-handwriting",
          label: "Transcribe this notebook's handwriting",
          available: (view) => view !== null,
          run: (view) => (view ? transcribe(view, false) : undefined),
        });
        const generateImage = (view: ViewContext): void => {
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
        };
        context.service("commands").register({
          id: "cloud-ai/generate-image",
          label: "Generate an image with AI",
          available: (view) => view !== null,
          run: (view) => {
            if (view) generateImage(view);
          },
        });
        cloud.registerImageSource(
          { label: "Generate with AI", icon: "sparkles", order: 50 },
          () => cloud.imageAvailable(),
          generateImage,
        );
        context.onView((view) => {
          cloud.registerAsk(
            view,
            (deps, options) =>
              new AskSession(
                { ...deps, ask: (turns, status) => runAskTools(deps.startAsk(turns, status)) },
                options,
              ),
          );
          let timer: number | undefined;
          document.subscribe(view, (event) => {
            if (event.kind !== "document.changed" || event.cause === "reload") return;
            if (timer !== undefined) window.clearTimeout(timer);
            timer = undefined;
            if (cloud.automaticEnabled()) {
              timer = window.setTimeout(() => {
                timer = undefined;
                void transcribe(view, true);
              }, AUTO_TRANSCRIPTION_IDLE_MS);
            }
          });
          view.resources.add({ dispose: () => window.clearTimeout(timer) });
        });
      },
    }),
  };
}
