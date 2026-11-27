import { PluginHostError } from "../sdk/errors";
import type {
  HandwritingModel,
  HandwritingPractice,
  HandwritingReading,
  HandwritingReadingDialog,
  HandwritingService,
  BackgroundStep,
  WordCheckStep,
  WordCorrection,
  SemanticSelection,
  SemanticReading,
  SemanticEdits,
} from "../sdk/handwriting";
import type { Resources, ViewHandle } from "../sdk/types";
import type { PluginSession } from "./host";

function isList(value: unknown): boolean {
  return Array.isArray(value);
}

export interface HandwritingPorts {
  background(view: ViewHandle, current: () => boolean): BackgroundStep | null;
  wordCheck(view: ViewHandle, current: () => boolean): WordCheckStep | null;
  watchWordChecking(view: ViewHandle, listener: () => void): { dispose(): void };
  watchWordCorrections(
    view: ViewHandle,
    current: () => boolean,
    resources: Resources,
    listener: (word: WordCorrection) => void,
  ): { dispose(): void };
  registerSelectionReader(
    view: ViewHandle,
    current: () => boolean,
    reader: (selection: SemanticSelection) => Promise<SemanticReading | undefined>,
    record: (edits: SemanticEdits) => void,
  ): { dispose(): void };
  learn(signal: AbortSignal): Promise<void>;
  enabled(): boolean;
  revision(view: ViewHandle): number | null;
  page(view: ViewHandle): { number: number; read(): Promise<HandwritingReading> } | null;
  model(): Promise<HandwritingModel>;
  readingDialog(view: ViewHandle, pageNumber: number, closed: () => void): HandwritingReadingDialog;
  practice(): HandwritingPractice;
  createPractice(set: number): Promise<void>;
  createSymbolPractice(): Promise<void>;
}

export function handwritingProvider(
  ports: HandwritingPorts,
): (session: PluginSession) => HandwritingService {
  return (session) => {
    const current = (): void => {
      if (session.resources.signal.aborted)
        throw new PluginHostError("StaleContext", session.pluginId, "The plugin has stopped");
    };
    return {
      background: (view) => {
        if (!session.isCurrent(view)) return null;
        return ports.background(view.id, () => session.isCurrent(view));
      },
      wordCheck: (view) => {
        if (!session.isCurrent(view)) return null;
        return ports.wordCheck(view.id, () => session.isCurrent(view));
      },
      watchWordChecking: (view, listener) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(listener);
        return view.resources.add(
          ports.watchWordChecking(view.id, () => {
            void guarded();
          }),
        );
      },
      watchWordCorrections: (view, listener) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(listener);
        return view.resources.add(
          ports.watchWordCorrections(
            view.id,
            () => session.isCurrent(view),
            view.resources,
            (word) => {
              void guarded(word);
            },
          ),
        );
      },
      registerSelectionReader: (view, reader, record) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(reader);
        const guardedRecord = session.guard(record);
        return view.resources.add(
          ports.registerSelectionReader(
            view.id,
            () => session.isCurrent(view),
            async (selection) => guarded(selection),
            (edits) => {
              void guardedRecord(edits);
            },
          ),
        );
      },
      learn: async () => {
        current();
        await ports.learn(session.resources.signal);
      },
      enabled: () => {
        current();
        return ports.enabled();
      },
      page: (view) => {
        if (!session.isCurrent(view)) return null;
        const revision = ports.revision(view.id);
        const page = ports.page(view.id);
        if (revision === null || !page) return null;
        const live = () => session.isCurrent(view) && ports.revision(view.id) === revision;
        const check = (): void => {
          if (!live())
            throw new PluginHostError("StaleContext", session.pluginId, "The page has changed");
        };
        return {
          pageNumber: page.number,
          get current() {
            return live();
          },
          model: async () => {
            check();
            const result = await ports.model();
            check();
            if (!result || typeof result !== "object")
              throw new PluginHostError(
                "ProviderFailure",
                session.pluginId,
                "Invalid handwriting model information",
              );
            const { name, layers, hidden, lmContexts, simd } = result;
            if (
              typeof name !== "string" ||
              ![layers, hidden, lmContexts].every(Number.isFinite) ||
              typeof simd !== "boolean"
            )
              throw new PluginHostError(
                "ProviderFailure",
                session.pluginId,
                "Invalid handwriting model information",
              );
            return { name, layers, hidden, lmContexts, simd };
          },
          read: async () => {
            check();
            const result = await page.read();
            check();
            if (
              !result ||
              !Number.isFinite(result.segment) ||
              !isList(result.lines) ||
              result.lines.some(
                (line) =>
                  !line ||
                  typeof line.text !== "string" ||
                  typeof line.greedy !== "string" ||
                  !line.timings ||
                  ![
                    line.frames,
                    line.timings.network,
                    line.timings.greedy,
                    line.timings.beam,
                  ].every(Number.isFinite),
              )
            )
              throw new PluginHostError(
                "ProviderFailure",
                session.pluginId,
                "Invalid handwriting result",
              );
            return {
              segment: result.segment,
              lines: result.lines.map(({ text, greedy, frames, timings }) => ({
                text,
                greedy,
                frames,
                timings: { network: timings.network, greedy: timings.greedy, beam: timings.beam },
              })),
            };
          },
        };
      },
      readingDialog: (view, pageNumber) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        if (!Number.isInteger(pageNumber) || pageNumber < 1)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page number");
        let owned: { dispose(): void } | null = null;
        let closed = false;
        const dialog = ports.readingDialog(view.id, pageNumber, () => {
          closed = true;
          owned?.dispose();
        });
        if (closed) {
          dialog.dispose();
          return { current: false, status() {}, show() {}, dispose() {} };
        }
        owned = view.resources.add(dialog);
        return {
          get current() {
            return !closed && session.isCurrent(view);
          },
          status: (text) => {
            if (!closed) dialog.status(text);
          },
          show: (model, reading, elapsed) => {
            if (!closed) dialog.show(model, reading, elapsed);
          },
          dispose: () => owned?.dispose(),
        };
      },
      practice: () => {
        current();
        const practice = ports.practice();
        return { setCount: practice.setCount, writtenSets: [...practice.writtenSets] };
      },
      createPractice: async (set) => {
        current();
        const { setCount } = ports.practice();
        if (!Number.isInteger(set) || set < 1 || set > setCount)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid practice set");
        await ports.createPractice(set);
      },
      createSymbolPractice: async () => {
        current();
        await ports.createSymbolPractice();
      },
    };
  };
}
