import type { Disposable, ViewContext } from "./types";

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

/** Host-owned practice files and their creation. */
export interface HandwritingService {
  learn(): Promise<void>;
  enabled(): boolean;
  page(view: ViewContext): HandwritingPageSession | null;
  readingDialog(view: ViewContext, pageNumber: number): HandwritingReadingDialog;
  practice(): HandwritingPractice;
  createPractice(set: number): Promise<void>;
  createSymbolPractice(): Promise<void>;
}
