import type {
  CloudAiService,
  AskConversationFactory,
  Disposable,
  ImageGeneration,
  Resources,
  TranscriptionJob,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface CloudAiPorts {
  automaticEnabled(): boolean;
  transcription(
    view: ViewHandle,
    automatic: boolean,
    current: () => boolean,
  ): Promise<TranscriptionJob | null>;
  image(view: ViewHandle, current: () => boolean, resources: Resources): ImageGeneration | null;
  registerAsk(
    view: ViewHandle,
    current: () => boolean,
    factory: AskConversationFactory,
  ): Disposable;
  imageAvailable(): boolean;
  registerImageSource(
    spec: { label: string; icon: string; order: number },
    available: () => boolean,
    run: (view: ViewHandle) => void,
  ): Disposable;
}

export function cloudAiProvider(ports: CloudAiPorts): (session: PluginSession) => CloudAiService {
  return (session) => ({
    automaticEnabled: () => !session.resources.signal.aborted && ports.automaticEnabled(),
    transcription: async (view, automatic) => {
      if (!session.isCurrent(view) || (automatic && !ports.automaticEnabled())) return null;
      return ports.transcription(view.id, automatic, () => session.isCurrent(view));
    },
    image: (view) =>
      session.isCurrent(view)
        ? ports.image(view.id, () => session.isCurrent(view), view.resources)
        : null,
    registerAsk: (view, factory) => {
      if (!session.isCurrent(view)) throw new Error("The notebook view has changed.");
      const guarded = session.guard(factory);
      return view.resources.add(
        ports.registerAsk(
          view.id,
          () => session.isCurrent(view),
          (deps, options) => {
            const conversation = guarded(deps, options);
            if (!conversation) throw new Error("Ask AI is unavailable.");
            return conversation;
          },
        ),
      );
    },
    imageAvailable: () => !session.resources.signal.aborted && ports.imageAvailable(),
    registerImageSource: (spec, available, run) => {
      const guardedAvailable = session.guard(available);
      const guardedRun = session.guard(run);
      return session.contribute(() =>
        ports.registerImageSource(
          spec,
          () => guardedAvailable() === true,
          (view) => {
            const context = session.viewContext(view);
            if (context) guardedRun(context);
          },
        ),
      );
    },
  });
}
