import { PluginHostError } from "../sdk/errors";
import type { HandwritingPractice, HandwritingService } from "../sdk/handwriting";
import type { PluginSession } from "./host";

export interface HandwritingPorts {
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
