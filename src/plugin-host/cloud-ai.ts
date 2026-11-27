import type { CloudAiService, ViewHandle } from "../sdk";
import type { PluginSession } from "./host";

export interface CloudAiPorts {
  automaticEnabled(): boolean;
  transcribeAutomatically(view: ViewHandle, current: () => boolean): Promise<void>;
}

export function cloudAiProvider(ports: CloudAiPorts): (session: PluginSession) => CloudAiService {
  return (session) => ({
    automaticEnabled: () => !session.resources.signal.aborted && ports.automaticEnabled(),
    transcribeAutomatically: async (view) => {
      if (!session.isCurrent(view) || !ports.automaticEnabled()) return;
      await ports.transcribeAutomatically(view.id, () => session.isCurrent(view));
    },
  });
}
