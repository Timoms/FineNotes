import type { ViewContext } from "./types";

/** The host keeps provider configuration, consent and credentials. */
export interface CloudAiService {
  automaticEnabled(): boolean;
  transcribeAutomatically(view: ViewContext): Promise<void>;
}

export const AUTO_TRANSCRIPTION_IDLE_MS = 30_000;
