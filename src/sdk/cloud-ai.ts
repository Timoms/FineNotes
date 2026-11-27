import type { ViewContext, Disposable } from "./types";
import type { AskConversationFactory } from "./ask";

/** The host keeps provider configuration, consent and credentials. */
export interface CloudAiService {
  automaticEnabled(): boolean;
  transcription(view: ViewContext, automatic: boolean): Promise<TranscriptionJob | null>;
  image(view: ViewContext): ImageGeneration | null;
  registerAsk(view: ViewContext, factory: AskConversationFactory): Disposable;
  imageAvailable(): boolean;
  registerImageSource(
    spec: { label: string; icon: string; order: number },
    available: () => boolean,
    run: (view: ViewContext) => void,
  ): Disposable;
}

export interface TranscriptionJob {
  readonly current: boolean;
  readonly cancelled: boolean;
  readonly pages: readonly { empty: boolean; recorded: boolean; unchanged: boolean }[];
  clear(indexes: readonly number[]): void;
  empty(cleared: number, unchanged: number): void;
  begin(): boolean;
  pageNumber(index: number): number | null;
  progress(page: number, done: number, total: number): void;
  read(index: number): Promise<boolean>;
  failure(page: number, error: unknown, done: number): void;
  success(done: number, total: number, unchanged: number): void;
  finish(): void;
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
