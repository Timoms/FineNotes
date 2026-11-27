import type { Disposable, ViewContext } from "./types";

export const DEVICE_READ_IDLE_MS = 4000;
export const DEVICE_READ_OPEN_MS = 2500;
export const DEVICE_READ_NEXT_MS = 300;
export const WORD_CHECK_WAIT_MS = 1500;

export interface HandwritingModel {
  name: string;
  layers: number;
  hidden: number;
  lmContexts: number;
  simd: boolean;
}

export interface HandwritingReading {
  segment: number;
  lines: readonly {
    text: string;
    greedy: string;
    frames: number;
    timings: { network: number; greedy: number; beam: number };
  }[];
}

export interface HandwritingPageSession {
  readonly pageNumber: number;
  readonly current: boolean;
  model(): Promise<HandwritingModel>;
  read(): Promise<HandwritingReading>;
}

export interface HandwritingReadingDialog extends Disposable {
  readonly current: boolean;
  status(text: string): void;
  show(model: HandwritingModel, reading: HandwritingReading, elapsed: number): void;
}

/** Practice sheets available for handwriting training. */
export interface HandwritingPractice {
  readonly setCount: number;
  readonly writtenSets: readonly (number | null)[];
}

/** One host-owned page reading, bound to a document and its page content. */
export interface BackgroundReading {
  readonly kind: "read";
  readonly current: boolean;
  load(): Promise<void>;
  begin(): void;
  read(): Promise<void>;
  fail(): void;
  commit(): Promise<void>;
  wordCheck(): WordCheckStep | null;
  finish(): void;
}

export interface WordCheckJob {
  readonly kind: "check";
  readonly current: boolean;
  read(): Promise<void>;
  classify(): Promise<void>;
  apply(): void;
  suggest(): Promise<void>;
  finish(): void;
}

export type WordCheckStep = { readonly kind: "wait" } | WordCheckJob;

export interface WordCorrectionRow {
  icon: string;
  label: string;
  sub?: string;
  run(): void;
}

/** A correction bound to the ink and document from which it was offered. */
export interface WordCorrection {
  readonly read: string;
  readonly suggestions: readonly string[];
  readonly margin: number | null;
  readonly threshold: number;
  readonly current: boolean;
  replace(word: string): string;
  show(content: {
    chips: readonly string[];
    onChip(word: string): void;
    rows: readonly WordCorrectionRow[];
  }): void;
  edit(submit: (text: string) => void): void;
  answer(kind: "misread" | "mistake" | "ignore", text: string): Promise<void>;
}

export type BackgroundStep =
  { readonly kind: "wait" } | { readonly kind: "clear"; apply(): void } | BackgroundReading;

/** Host-owned practice files and their creation. */
export interface HandwritingService {
  background(view: ViewContext): BackgroundStep | null;
  wordCheck(view: ViewContext): WordCheckStep | null;
  watchWordChecking(view: ViewContext, listener: () => void): Disposable;
  watchWordCorrections(view: ViewContext, listener: (word: WordCorrection) => void): Disposable;
  learn(): Promise<void>;
  enabled(): boolean;
  page(view: ViewContext): HandwritingPageSession | null;
  readingDialog(view: ViewContext, pageNumber: number): HandwritingReadingDialog;
  practice(): HandwritingPractice;
  createPractice(set: number): Promise<void>;
  createSymbolPractice(): Promise<void>;
}
