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
  links(): HandwrittenLinkJob | null;
  wordCheck(): WordCheckStep | null;
  finish(): void;
}

/** Link discovery over one page reading; the host retains ink and recognition. */
export interface HandwrittenLinkJob {
  readonly current: boolean;
  readonly lines: readonly { text: string; greedy: string }[];
  read(index: number): Promise<void>;
  apply(): void;
}

export interface SemanticWord {
  text: string;
  strokeIds: string[];
  at?: { line: number; start: number; end: number };
}

export interface SemanticReading {
  text: string;
  fixes: { token: string; words: readonly string[] }[];
  words: SemanticWord[];
}

export interface SemanticSelection {
  readonly current: boolean;
  readonly enabled: boolean;
  cached(): { text: string; words: SemanticWord[]; spelling: SemanticSpelling | null } | null;
  read(): Promise<string>;
}

export interface SemanticSuggestion {
  words: readonly string[];
  margin: number;
}

export interface SemanticSpelling {
  readonly current: boolean;
  readonly threshold: number;
  flagged(): Promise<SemanticWord[]>;
  cached(word: SemanticWord): SemanticSuggestion | null | undefined;
  suggest(words: readonly SemanticWord[]): Promise<readonly (SemanticSuggestion | null)[] | null>;
  retry(): Promise<SemanticSpelling | null>;
  fix(
    word: SemanticWord,
    suggestion: SemanticSuggestion,
  ): { token: string; words: readonly string[] };
}

export interface SemanticEdits {
  readonly current: boolean;
  readonly count: number;
  record(index: number): void;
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
  registerSelectionReader(
    view: ViewContext,
    reader: (selection: SemanticSelection) => Promise<SemanticReading>,
    record: (edits: SemanticEdits) => void,
  ): Disposable;
  learn(): Promise<void>;
  enabled(): boolean;
  page(view: ViewContext): HandwritingPageSession | null;
  readingDialog(view: ViewContext, pageNumber: number): HandwritingReadingDialog;
  practice(): HandwritingPractice;
  createPractice(set: number): Promise<void>;
  createSymbolPractice(): Promise<void>;
}
