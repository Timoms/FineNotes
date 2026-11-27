import {
  DEVICE_READ_IDLE_MS,
  DEVICE_READ_OPEN_MS,
  DEVICE_READ_NEXT_MS,
  WORD_CHECK_WAIT_MS,
  type WordCheckStep,
  type WordCorrection,
  type PluginDefinition,
} from "../../sdk";

export function handwritingPlugin(): PluginDefinition {
  return {
    manifest: {
      id: "handwriting",
      name: "Handwriting",
      version: "1.0.0",
      api: "^0.1.0",
      capabilities: ["commands", "handwriting", "ui", "document"],
    },
    create: () => ({
      activate(context) {
        const handwriting = context.service("handwriting");
        const document = context.service("document");
        context.onView((view) => {
          handwriting.watchWordCorrections(view, (word: WordCorrection) => {
            if (!word.current) return;
            const misread =
              word.suggestions.length > 0 && word.margin !== null && word.margin < word.threshold;
            const answer = (kind: "misread" | "mistake" | "ignore", text: string): void => {
              if (word.current) void word.answer(kind, text);
            };
            const correct = {
              icon: "pencil",
              label: "Correct the reading…",
              run: () => {
                if (word.current) word.edit((text) => answer("misread", text));
              },
            };
            const wrote = {
              icon: "check",
              label: "That's what I wrote",
              sub:
                !misread && word.suggestions[0]
                  ? `Closest word: ${word.suggestions[0]}`
                  : undefined,
              run: () => answer("mistake", word.read),
            };
            const add = {
              icon: "eye-off",
              label: "Add to dictionary",
              sub: "Never underline it again",
              run: () => answer("ignore", word.read),
            };
            word.show({
              chips: misread ? word.suggestions : [],
              onChip: (suggestion) => answer("misread", word.replace(suggestion)),
              rows: misread ? [correct, wrote, add] : [wrote, add, correct],
            });
          });
          let timer: number | undefined;
          let wordTimer: number | undefined;
          const scheduleWords = (): void => {
            if (wordTimer !== undefined) window.clearTimeout(wordTimer);
            if (!view.resources.signal.aborted)
              wordTimer = window.setTimeout(() => void checkWords(), WORD_CHECK_WAIT_MS);
          };
          const runWords = async (step: WordCheckStep | null): Promise<void> => {
            if (!step) return;
            if (step.kind === "wait") {
              scheduleWords();
              return;
            }
            try {
              await step.read();
              if (!step.current) return;
              await step.classify();
              if (!step.current) return;
              step.apply();
              await step.suggest();
            } catch {
              // Missing model or failed recognition leaves no new underline.
            } finally {
              step.finish();
            }
          };
          const checkWords = async (): Promise<void> => {
            wordTimer = undefined;
            if (!view.resources.signal.aborted) await runWords(handwriting.wordCheck(view));
          };
          handwriting.watchWordChecking(view, scheduleWords);
          scheduleWords();
          const schedule = (delay: number): void => {
            if (timer !== undefined) window.clearTimeout(timer);
            if (view.resources.signal.aborted || !handwriting.enabled()) return;
            timer = window.setTimeout(() => void next(), delay);
          };
          const next = async (): Promise<void> => {
            timer = undefined;
            if (view.resources.signal.aborted || !handwriting.enabled()) return;
            const step = handwriting.background(view);
            if (!step) return;
            if (step.kind === "wait") {
              schedule(DEVICE_READ_IDLE_MS);
              return;
            }
            if (step.kind === "clear") {
              step.apply();
              schedule(DEVICE_READ_NEXT_MS);
              return;
            }
            try {
              try {
                await step.load();
              } catch {
                return;
              }
              if (!step.current) {
                schedule(DEVICE_READ_IDLE_MS);
                return;
              }
              step.begin();
              try {
                await step.read();
              } catch {
                if (step.current) {
                  step.fail();
                  schedule(DEVICE_READ_NEXT_MS);
                }
                return;
              }
              if (!step.current) {
                schedule(DEVICE_READ_IDLE_MS);
                return;
              }
              await step.commit();
              if (step.current) await runWords(step.wordCheck());
              schedule(DEVICE_READ_NEXT_MS);
            } finally {
              step.finish();
            }
          };
          document.subscribe(view, (event) => {
            if (event.kind === "page.active") scheduleWords();
            if (event.kind === "document.changed")
              schedule(event.cause === "reload" ? DEVICE_READ_OPEN_MS : DEVICE_READ_IDLE_MS);
          });
          view.resources.add({
            dispose: () => {
              if (timer !== undefined) window.clearTimeout(timer);
              if (wordTimer !== undefined) window.clearTimeout(wordTimer);
            },
          });
          schedule(DEVICE_READ_OPEN_MS);
        });
        const commands = context.service("commands");
        commands.register({
          id: "handwriting/learn",
          legacyObsidianId: "learn-handwriting",
          label: "Learn my handwriting from the practice files",
          run: () => handwriting.learn(),
        });
        commands.register({
          id: "handwriting/read-page",
          legacyObsidianId: "read-handwriting-on-device",
          label: "Show this page read on this device",
          available: (view) => view !== null && handwriting.enabled(),
          run: async (view) => {
            if (!view) return;
            const page = handwriting.page(view);
            if (!page) {
              context.service("ui").notice("FineNotes: no page to read.");
              return;
            }
            const dialog = handwriting.readingDialog(view, page.pageNumber);
            try {
              dialog.status("Loading the model…");
              const model = await page.model();
              if (!page.current) {
                dialog.dispose();
                return;
              }
              if (!dialog.current) return;
              dialog.status(`Reading page ${page.pageNumber}…`);
              const started = performance.now();
              const reading = await page.read();
              if (page.current && dialog.current)
                dialog.show(model, reading, performance.now() - started);
            } catch (error) {
              if (!page.current) dialog.dispose();
              else if (dialog.current)
                dialog.status(
                  `Could not read the page: ${error instanceof Error ? error.message : String(error)}`,
                );
            }
          },
        });
        commands.register({
          id: "handwriting/practice",
          legacyObsidianId: "write-handwriting-practice",
          label: "Write a handwriting practice set",
          run: async () => {
            const { setCount, writtenSets } = handwriting.practice();
            const counts = Array.from(
              { length: setCount },
              (_, i) => writtenSets.filter((set) => set === i + 1).length,
            );
            const next = counts.indexOf(Math.min(...counts)) + 1;
            await handwriting.createPractice(next);
          },
        });
        commands.register({
          id: "handwriting/symbol-practice",
          legacyObsidianId: "write-handwriting-symbol-practice",
          label: "Write a handwriting symbol sheet",
          run: () => handwriting.createSymbolPractice(),
        });
      },
    }),
  };
}
