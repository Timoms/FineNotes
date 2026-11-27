import type { ViewContext } from "./types";

/** The host keeps provider configuration, consent and credentials. */
export interface CloudAiService {
  automaticEnabled(): boolean;
  transcribeAutomatically(view: ViewContext): Promise<void>;
  image(view: ViewContext): ImageGeneration | null;
}

export type ImageAspect = "square" | "landscape" | "portrait";

export interface ImageGeneration {
  readonly current: boolean;
  show(generate: (prompt: string, aspect: ImageAspect) => Promise<boolean>): void;
  configure(aspect: ImageAspect): void;
  confirm(): Promise<boolean>;
  generate(prompt: string, aspect: ImageAspect): Promise<{ bytes: Uint8Array; mimeType: string }>;
  place(picture: { bytes: Uint8Array; mimeType: string }, prompt: string): Promise<void>;
}

export const AUTO_TRANSCRIPTION_IDLE_MS = 30_000;
