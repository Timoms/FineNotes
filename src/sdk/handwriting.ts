/** Practice sheets available for handwriting training. */
export interface HandwritingPractice {
  readonly setCount: number;
  readonly writtenSets: readonly (number | null)[];
}

/** Host-owned practice files and their creation. */
export interface HandwritingService {
  practice(): HandwritingPractice;
  createPractice(set: number): Promise<void>;
  createSymbolPractice(): Promise<void>;
}
