import type {
  CloudAiService,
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
  });
}
