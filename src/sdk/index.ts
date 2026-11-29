/**
 * The FineNotes plugin SDK: the only module a plugin imports from FineNotes.
 * See docs/architecture/PLUGIN_SDK_SPEC.md.
 */

export type * from "./types";
export { PluginHostError, isPluginHostError } from "./errors";
export { SDK_VERSION, satisfiesRange } from "./version";
export { isContributionIdOf, checkContributionId } from "./ids";
export type * from "./pickers";
export type * from "./content";
export type * from "./templates";
export type * from "./calculator";
export type * from "./search";
export type * from "./handwriting";
export type * from "./cloud-ai";
export type * from "./audio";
export type * from "./notebook-import";
export type * from "./notebook-export";
export type * from "./export-selection";
export type * from "./selection-placement";
export {
  pastePlacement,
  clampPastePlacement,
  PASTE_OFFSET,
  PASTE_MAX_STEPS,
} from "./selection-placement";
export {
  allExportPages,
  toggleExportSelection,
  parsePageRange,
  formatExportRange,
} from "./export-selection";
export type * from "./audio-replay";
export { writtenCount, fadedAt, writingAt } from "./audio-replay";
export type * from "./ask";
export {
  ASK_MAX_PAGES,
  ASK_MAX_TOOL_ROUNDS,
  buildAskFirstTurn,
  attachRefusal,
  shownText,
  pagesPhrase,
} from "./ask";
export { AUTO_TRANSCRIPTION_IDLE_MS } from "./cloud-ai";
export {
  DEVICE_READ_IDLE_MS,
  DEVICE_READ_OPEN_MS,
  DEVICE_READ_NEXT_MS,
  WORD_CHECK_WAIT_MS,
} from "./handwriting";

export type * from "./editors";

export { PALETTE } from "./colors";
export { STICKERS, STICKER_CATEGORIES, stickerSvg, stickerFileName } from "./stickers";
export type { Sticker, StickerCategory, StickerInk } from "./stickers";

export {
  BASE_LABELS,
  add,
  calculate,
  deleteLast,
  evaluate,
  formatValue,
  isRational,
  parseExpression,
  rational,
  subtract,
  usesVariable,
} from "./calculator-engine/calculator";
export type { AngleMode, CalcNode, CalcValue, NumberBase } from "./calculator-engine/calculator";
export {
  KEY_TABS,
  NUMBER_ROWS,
  TAB_ROWS,
  backspace,
  boxes,
  fittedFontSize,
  hintFor,
  keyEnabled,
  keyboardKey,
  moveCursor,
  moveToBox,
  nextBox,
  shownKey,
  spellAns,
  typeInto,
  toEnd,
  typeKey,
  withCursor,
} from "./calculator-engine/calculator-keys";
export type { CalcAction, CalcKey, Entry, KeyTab } from "./calculator-engine/calculator-keys";
export {
  CALC_WINDOW_MIN,
  defaultCalcPlace,
  historyOf,
  withCalcWindow,
  withEntry,
  withPrefs,
  withoutHistory,
} from "./calculator-engine/calculator-store";
export type { CalcEntry, CalculatorData } from "./calculator-engine/calculator-store";
