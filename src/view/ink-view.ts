/**
 * The notebook view: one ink note (`.notebook.md`, `.page.md`, or the older
 * `.ink.md`) open in a tab. Obsidian reads and writes the file; this view
 * turns its text into a notebook and back, and puts the pieces on screen:
 *
 *   .finenotes-x-view                the tab's content
 *     .finenotes-x-toolbar           tools and actions (toolbar.ts)
 *     .finenotes-x-body              a row:
 *       .finenotes-x-pagesidebar       page thumbnails, shown on request (page-sidebar.ts)
 *       .finenotes-x-surface           the pages themselves (ink-surface.ts)
 *     .finenotes-x-textpanel         the note's Markdown text layer (text-panel.ts)
 *
 * Drawing, erasing, selecting and zooming belong to the surface. What stays
 * here is what concerns the file and the note as a whole: loading and saving
 * (with the guard in load-guard.ts), the text layer, transcription and the
 * AI menu, pages, pictures, scans and export.
 */

import { SetTextBoxOnPage } from "../model/text-commands";
import { SetFurniture, furnitureText } from "../model/furniture";
import { SetPageTab, nextTabColor } from "../model/page-tabs";
import type {
  AssistanceSnapshot,
  CoverChoices,
  RecentTemplates,
  Resources,
  SearchDialog,
  BackgroundStep,
  WordCheckStep,
  WordCheckJob,
  WordCorrection,
  HandwrittenLinkJob,
  SemanticSelection,
  SemanticReading,
  SemanticSpelling,
  SemanticEdits,
  ImageGeneration,
  AudioCloudJob,
  AudioDeviceJob,
  AudioTranscriptionMenu,
  AudioReplayHandler,
  AudioPlaybackHandler,
  AudioRecordingHandler,
  PdfExportHandler,
  PdfImportHandler,
  PenGestureContext,
  PenStartJob,
  EraserDabJob,
  EraserGestureJob,
  ShapePresetJob,
  SelectionGestureHandler,
  RulerPointerHandler,
  AskConversation,
  AskConversationFactory,
  AskPagesResult,
  AskToolJob,
  TranscriptionJob,
  TemplateStart,
  TemplateTarget,
} from "../sdk";
import { ASK_MAX_PAGES } from "../sdk";
import { type HostPlacement, libraryFolderOf } from "../plugin-host/content";
import type { QuickPalette, QuickPaletteSlot } from "./floating-pen-menu";
import { readShapeToolStyle } from "../model/shape-style";
import { notebookKeyScope } from "./notebook-keys";
import { rememberWheelColor } from "../model/color-wheel";
import { WritingControls } from "./writing-controls";
import { PluginLayer } from "./plugin-layer";
import { renderControls } from "../ui/plugin-dialog";
import { mmToPage, pageToMm } from "../model/units";
import { clampEraserSize, eraserStops, quickEraserSizes } from "../model/eraser-sizes";
import { RESERVED_TOOLBAR_ALIASES, type GuardedCall } from "../plugin-host/ui";
import type { DocumentPorts } from "../plugin-host/document";
import type {
  Control,
  Disposable,
  DocumentEditIntent,
  DocumentEvent,
  DocumentSnapshot,
  PageInspection,
  DrawingSettings,
  EraserFilter,
  EraserMode,
  EraserSnapshot,
  NativeTool,
  PenChange,
  PenSnapshot,
  ShapeChange,
  ShapeSnapshot,
  TextChange,
  TextSnapshot,
  PageSnapshot as PluginPageSnapshot,
  RulerSettings,
  RulerSnapshot,
  SelectionMode,
  RenderTarget,
} from "../sdk/types";
import {
  Component,
  Modal,
  Notice,
  Platform,
  TextFileView,
  TFile,
  type WorkspaceLeaf,
  normalizePath,
} from "obsidian";
import {
  DEFAULT_ERASER_SIZE,
  ERASER_SIZES,
  ICON_INK_VIEW,
  PALETTE,
  SIZES,
  VIEW_TYPE_INK,
} from "../constants";
import {
  type AttachmentKind,
  type InkDocument,
  type PageComment,
  type Page,
  type TextBoxElement,
  strokeBounds,
  emptyDocument,
} from "../model/document";
import { DocumentEncoder, buildInkFile, parseInkFile } from "../model/serialize";
import { BackgroundSaver } from "./background-save";
import type { RecognitionProvider } from "../recognition/provider";
import { MANUAL_PROVIDER_ID } from "../recognition/manual";
import { readTextSection, writeTextSection } from "../recognition/text-layer";
import {
  type TranscriptUpdate,
  hasAskableContent,
  hasTranscribableContent,
  pageContentHash,
  pageKeys,
  transcriptHashes,
  transcriptSources,
  renamedLinkTargets,
  syncLinkIndex,
  updatePageTranscripts,
} from "../recognition/page-transcripts";
import { adoptTaskStates, notebookTasks, syncTaskIndex } from "../recognition/task-index";
import { makeTask } from "../model/tasks";
import { type RenderedPage, renderPageForAi } from "../recognition/page-render";
import { type DeviceReading, aiKeyFolded, buildAiMenu } from "../recognition/ai-menu-model";
import { learnedRecord, practiceFiles, readPracticeGlyph } from "./handwriting-learning";
import {
  type ChatImage,
  type ChatTurn,
  buildAskSystemPrompt,
  buildAskToolsPrompt,
} from "../recognition/ai-chat";
import { type AskToolCall, searchResultText } from "../recognition/ask-tools";
import { generatedImageName } from "../recognition/ai-image";
import { nextElementId, textBoxFrame } from "../recognition/ai-placement";
import {
  type AskToolOutcome,
  type GeneratedPicture,
  createAskToolJob,
  generateImage,
  targetLabel,
} from "../recognition/ai-client";
import { InkSurface, type StickerSaveTarget } from "./ink-surface";
import { PdfBackdropCache } from "./pdf-backdrop";
import { PdfTextCache } from "./pdf-text-source";
import { acquirePdfWorker, releasePdfWorker } from "./pdf-worker";
import { vaultPathFromDrop } from "../model/file-drop";
import { measurePdfPages } from "./pdf-pages";
import { VaultPaperLibrary } from "./paper-library-host";
import { renderPageThumbnail, type PageDecorationLists } from "../canvas/renderer";
import {
  PAPER_COPY_PREFIX,
  type PaperEntry,
  existingCopy,
  paperBackdrop,
  paperGeometry,
  paperName,
} from "../model/paper-library";
import { cloneGeneratedBackdrop } from "../model/generated-paper";
import { PdfImportModal, VaultPdfSuggestModal } from "./pdf-import-modal";
import { WriteHold } from "./write-hold";
import { VaultBackdropRenderer } from "./backdrop-renderer";
import { VaultImageCache } from "./image-cache";
import {
  measureImage,
  pickImageFile,
  prepareImageBytes,
  saveImageAttachment,
} from "./image-import";
import { copyPictureToSystemClipboard } from "./picture-clipboard";
import { type ImageMenuContext, type InsertImageOptions, imageMenuEntries } from "./image-menu";
import { isImagePath, mimeForExtension, normalizeMime } from "../canvas/image-raster";
import { newImageElement, placeImageBox } from "../model/images";
import type { ImageElement, PageSection } from "../model/document";
import { ScanSheet } from "./scan-sheet";
import type { ScanItem } from "./scan-io";
import { type SavedItem, buildScanInsert, scanFileName } from "../model/scan-commands";
import { graphStateFor, newGraphState } from "./calculator-graph";
import { drawGraphMath } from "./math-box";
import { calculatorGraph } from "./plugin-calculator";
import type { HostCalculatorGraph } from "../plugin-host/calculator";
import type { FloatingWindowRequest, HostFloatingWindow } from "../plugin-host/ui";
import { openPluginFloatingWindow } from "../ui/plugin-floating-window";
import {
  parseCalculatorData,
  windowOf,
  withWindow,
} from "../sdk/calculator-engine/calculator-store";
import { GraphWindow } from "./graph-window";
import { centredOrigin } from "../sdk/calculator-engine/calculator-keys";
import { evaluate, formatValue, type NumberBase } from "../sdk/calculator-engine/calculator";
import { calculateNote } from "../model/calculation-notes";
import { canInkMath, inkFromSample, inkMath } from "../ink/math-glyphs";
import { calculatorInk } from "../ink/calculator-ink";
import { parseRulerSettings } from "./ruler";
import { FloatingPenMenu } from "./floating-pen-menu";
import { type CompanionAction, companionActionsOf } from "../model/companion-menu";
import {
  AddGraph,
  EditGraph,
  GRAPH_DEFAULT_H,
  GRAPH_DEFAULT_W,
  graphFrameHeight,
  graphFromSpec,
  nextGraphId,
  specOfGraph,
} from "../model/graph-element";
import type { GraphElement } from "../model/document";
import type { GraphSpec } from "../model/graph";
import { type Stroke } from "../model/document";
import { AddStrokeToPage } from "../model/page-commands";
import { AddTable } from "../model/table-commands";
import { setCellText } from "../model/table";
import { nextTableId } from "../model/table";
import { makeTable } from "../model/table";
import { presetGeometry } from "../ink/shape-geometry";
import { CommentModal } from "./comment-modal";
import {
  AddComment,
  MAX_COMMENT_LENGTH,
  RemoveComment,
  SetCommentResolved,
  SetCommentText,
  nextCommentId,
} from "../model/comments";
import { type AskAiHost, AskAiModal, AskChatPanel } from "./ask-ai-modal";
import {
  listChats,
  readAttachment,
  readChat,
  trashChat,
  writeChat,
  type ChatRevision,
} from "./ask-chats-io";
import {
  type FileKind,
  type FileRow,
  folderRows,
  notebookImages,
  recordingTranscripts,
} from "../model/notebook-files";
import { pdfsBehind } from "../recognition/ask-attachments";
import { chatsFolderFor } from "../recognition/ask-chat-file";
import { GenerateImageModal } from "./generate-image-modal";
import { AddPage, type Command, InsertImage, RemovePage } from "../model/commands";
import {
  AddTextBoxToPage,
  AtomicDocumentCommand,
  ClearPage,
  MovePage,
  duplicatePageAfter,
  pageToInsertAfter,
  type InsertPosition,
  CompositeCommand,
  SetPageBookmark,
  SetPageTemplate,
  insertIndexFor,
  pageFromTemplate,
} from "../model/page-commands";
import { SetPageTitle, SetSection, nextSectionId, normalizePageTitle } from "../model/contents";
import { DuplicatePages, MovePages, RemovePages, isNoOpBlockMove } from "../model/page-order";
import { ReceivePages, transferNotice, transferRefusal } from "../model/page-transfer";
import type { TransferReceipt } from "../main";
import { ConfirmModal } from "../ui/confirm-modal";
import { type MoveChoice, MovePagesModal } from "./move-pages-modal";
import {
  externalUrl,
  isExternalTarget,
  linkStrokes,
  linkTargets,
  renameLinkTargets,
} from "../model/links";
import { LinkSuggestModal } from "./link-modal";
import { inkForReading, readingText } from "./handwriting";
import { type HandwrittenLink, findHandwrittenLinks } from "../recognition/handwritten-links";
import type { PageReading } from "../recognition/hwr/recognizer";
import { type ReadWord, readWords, strokeKey } from "../recognition/hwr/corrections";
import { type ReadLine, lineHits, pageHits, searchMatchTarget } from "../search/hit-strokes";
import { inkBounds } from "../model/tasks";
import {
  type LexiconSuggestion,
  SUGGEST_MARGIN,
  replaceCore,
  wordCore,
} from "../recognition/hwr/lexicon";
import { editedWords, matchCase, selectionWords } from "../recognition/hwr/selection-words";
import type { SpellingFix } from "./spelling-row";
import { WordPopover } from "./word-popover";
import { WordCorrectionModal } from "./word-check";
import { nextDeviceStep } from "../recognition/device-reading";
import type { LinkableNote } from "../search/link-choices";
import {
  type PageGeometry,
  type Ruling,
  type SyntheticBackdrop,
  isCoverRuling,
} from "../model/document";
import {
  COVER_COLORS,
  COVER_SECTIONS,
  type PaperColorId,
  paperColorOf,
  paperLabel,
  paperTemplateFor,
  parseRecent,
  popoverTemplates,
  pushRecent,
  sizeGeometry,
  sizeOf,
} from "../model/templates";
import { paperStyleOf, styledBackdrop } from "../canvas/paper-style";
import { SetSingle, changeCover } from "../model/notebook-commands";
import { resolveAttachmentFolder } from "../model/attachment-folders";
import { relinkDocument } from "../model/moved-files";
import { SetScrollDirection, scrollDirectionOf } from "../model/scroll-direction";
import { type NotebookInfo, NoteSettingsModal } from "./note-settings-modal";
import { SetReadOnly, isReadOnly } from "../model/read-only";
import { coverColorOfDocument, notebookName, renamePlan } from "../model/notebook-info";
import { ExportPdfModal, type ExportedPdf } from "./export-modal";
import { penGesturesOf } from "../ink/pen-gestures";
import { NotebookSearchModal } from "./search-modal";
import {
  type PageText,
  collectPageText,
  searchPages,
  pageFromSubpath,
  pageInThisNotebook,
  folderNotebookSidecarPath,
  transcriptSidecarPath,
} from "../search/notebook-search";
import { pageLinkLabel } from "./page-embed-model";
import {
  type PdfExportSources,
  exportPagesToPdf,
  paintPagePreview,
  writePagesToPdf,
} from "./pdf-export";
import { withNewVaultOutput } from "./vault-output";
import { exportBaseName } from "../export/page-range";
import { normalizeFolder, stripInkSuffix, uniqueFileName } from "../model/new-notebook";
import { TEMPLATE_EXTENSION, buildTemplatePackage } from "../import/template-package";
import { SaveTemplateModal, type TemplateDetails } from "./template-ui";
import { ShortcutsModal } from "../ui/shortcuts-modal";
import { ContentsTitleModal } from "./contents-title-modal";
import { TaskModal } from "./task-modal";
import { sanitizeTextStyle, textStyleOf } from "../model/text-style";
import { DEFAULT_SHAPE_COLOR, parseHexColor, recentColorsOf } from "../model/colors";
import { paintTemplatePreview } from "./template-picker";
import { type TemplateBrowserWidget, mountTemplateBrowser } from "../ui/template-widgets";
import {
  type HostTemplateBrowser,
  type HostTemplateBrowserOptions,
  type HostTemplateChoice,
  KEEP_SIZE,
} from "../plugin-host/templates";
import { type PaperTheme, paperTheme } from "../canvas/backdrop";
import { lassoFilterOf, lassoModeOf } from "../canvas/lasso";
import { eraserFilterOf } from "../ink/stroke-eraser";
import {
  type PageAction,
  PageSidebar,
  type PageSidebarRenderOptions,
  thumbnailRasterScale,
  type SelectionAction,
} from "./page-sidebar";
import {
  PEN_TYPES,
  Toolbar,
  type ActiveTool,
  type ToolbarState,
  eraserFilterFor,
  eraserModeFor,
  eraserSizeFor,
  penOfState,
  penTypeFor,
} from "./toolbar";
import { ToolbarEditorModal } from "./toolbar-editor-modal";
import { type MoreActionId, type ToolbarItemId, toolbarItemsOf } from "../model/toolbar-items";
import { penInksOf } from "../model/pen-inks";
import { penStabilizationOf } from "../model/pen-stabilization";
import { addSavedPen, openingTool, savedPenOf, savedPensOf } from "../model/saved-pens";
import { PANEL_SLIDE_MS, type PageSnapshot } from "./motion";
import {
  type LastPages,
  forgetInLastPages,
  lastPageIndex,
  parseLastPages,
  rememberPage,
  renameInLastPages,
} from "../model/last-page";
import { NoteAudio } from "./note-audio";
import { LoadGuard } from "./load-guard";
import { keepNotebookRecovery } from "./notebook-recovery";
import { TextPanel } from "./text-panel";
import type GoodObsidianPlugin from "../main";
import type { GoodObsidianSettings } from "../settings";
import { attachmentDefaults, shownPaperTheme } from "../settings-data";
import { penCursorStyleOf } from "./pen-cursor";
import { errorMessage } from "../util/errors";
import { writeSystemText } from "./system-clipboard";
import { obsidianOpenUri } from "../model/home-link";

/** Strokes likely belonging to the equation line that just ended. */
export function calculationLineStrokes(strokes: readonly Stroke[], latest: Stroke): Stroke[] {
  const anchor = strokeBounds(latest);
  if (!anchor) return [];
  const centreY = (anchor.minY + anchor.maxY) / 2;
  const reach = Math.max(42, (anchor.maxY - anchor.minY) * 3);
  const cutoff = latest.t0 === undefined ? null : latest.t0 - 30_000;
  return strokes
    .filter((stroke) => {
      if (stroke.tool !== "pen" || stroke.shape) return false;
      if (cutoff !== null && stroke.t0 !== undefined && stroke.t0 < cutoff) return false;
      const bounds = strokeBounds(stroke);
      if (!bounds || bounds.minX > anchor.maxX + 20) return false;
      const y = (bounds.minY + bounds.maxY) / 2;
      return Math.abs(y - centreY) <= reach;
    })
    .slice(-60);
}

function unionStrokeBounds(
  strokes: readonly Stroke[],
): { minX: number; minY: number; maxX: number; maxY: number } | null {
  const bounds = strokes.map(strokeBounds).filter((value) => value !== null);
  if (bounds.length === 0) return null;
  return {
    minX: Math.min(...bounds.map((value) => value.minX)),
    minY: Math.min(...bounds.map((value) => value.minY)),
    maxX: Math.max(...bounds.map((value) => value.maxX)),
    maxY: Math.max(...bounds.map((value) => value.maxY)),
  };
}

/** Quiet time after the page being read changes before it is remembered. */
const LAST_PAGE_DEBOUNCE_MS = 500;

/** Shown when an edit is refused because the note's load was held. */
const READ_ONLY_NOTICE = "FolioWorks: this notebook is read-only until its ink loads cleanly.";
const CLOSE_SAVE_ATTEMPTS = 3;
/** How long the page in view must stay before it is checked for misread words, ms. */
/** Pause after the last stroke before Calculation Notes reads its line. */
const CALCULATION_NOTE_WAIT_MS = 700;
/** Edit graph and a graph window line open the calculator, which the Calculator plugin provides. */
const CALCULATOR_OFF =
  "FolioWorks: the Calculator plugin is not running, so the calculator cannot open.";
/** How long after one "this notebook is read-only" notice the next may show, ms. */
const READ_ONLY_NOTICE_MS = 4000;
/** How long after a notebook opens "Update available" appears, ms: once the bar is laid out. */
const UPDATE_TIP_DELAY_MS = 1500;

/** Shown once when a load is held (see load-guard.ts). */
const HELD_LOAD_NOTICE =
  "FolioWorks: this notebook's ink did not load, perhaps because the file has not " +
  "finished syncing. Nothing on disk has changed. The notebook stays read-only until it " +
  "loads cleanly: reopen it once the sync is done.";

/**
 * The tools as the settings left them, for a view that has just opened: the
 * pen last written with, in any notebook (FineNotes#24), else the defaults.
 */
function toolStateFrom(s: GoodObsidianSettings): ToolbarState {
  const last = savedPenOf(s.lastPen);
  // Without a last pen, a notebook opens with the Fountain pen, a pressure pen.
  const spec = PEN_TYPES.find((type) => type.id === last?.type) ?? PEN_TYPES[0];
  const inks = penInksOf(s.penInks);
  return {
    tool: openingTool(s.defaultTool, last),
    color: last?.color ?? s.defaultColor,
    size: last?.size ?? s.defaultSize,
    penType: last?.type,
    pressureEnabled: s.pressureWidth && spec.pressure,
    shapeSnapEnabled: s.drawAndHold,
    eraserMode: s.eraserMode,
    eraserSize: s.eraserSize,
    eraserFilter: eraserFilterOf(s.eraserFilter),
    lassoMode: lassoModeOf(s.lassoMode),
    lassoFilter: lassoFilterOf(s.lassoFilter),
    textStyle: sanitizeTextStyle(s.textStyle),
    textPinned: s.textToolPinned === true,
    textDragSize: s.textDragSize === true,
    penAutoShape: s.penAutoShape === true,
    penGestures: penGesturesOf(s.penGestures),
    shapeColor: parseHexColor(s.shapeColor ?? "") ?? DEFAULT_SHAPE_COLOR,
    shapeStyle: readShapeToolStyle(s.shapeStyle),
    tableHeader: s.tableHeader === true,
    recentColors: recentColorsOf(s.recentColors),
    // The pen in hand's row is its own, when it has one (model/pen-inks.ts).
    penColors: inks[spec.id]?.colors ?? (Array.isArray(s.penColors) ? [...s.penColors] : undefined),
    penInks: inks,
    penStabilization: penStabilizationOf(s.penStabilization),
  };
}

/** What this device is, for a practice file's training data: "ipad", "android", "mac"… */
function deviceKind(): string {
  if (Platform.isIosApp) return Platform.isTablet ? "ipad" : "iphone";
  if (Platform.isAndroidApp) return Platform.isTablet ? "android-tablet" : "android";
  if (Platform.isMacOS) return "mac";
  if (Platform.isWin) return "windows";
  if (Platform.isLinux) return "linux";
  return "unknown";
}

/** The Files tab's kind, for every notebook opened in this session. */
let lastFileKind: FileKind = "recordings";

/** A page's latest reading on this device, for lassoed ink (`readSelection`). */
interface PageWords {
  hash: string;
  words: ReadWord[];
  /** Every stroke on its read lines, and each line's text. */
  read: Set<string>;
  lines: string[];
  /** Each line's text and its ink's word groups, for search to find words in (2.5.1). */
  readLines: ReadLine[];
  /** The worker's id for it, while it keeps its log-probabilities. */
  id?: number;
}

/** What lassoed ink says, for a dialog's field. */
interface SelectionText {
  text: string;
  /** Words the ink may say otherwise (spelling-row.ts). */
  fixes: SpellingFix[];
  /** The page's read words it was taken from; empty when read afresh. */
  words: ReadWord[];
}

/** A page's words as last read, for its underlines (`checkWords`). */
interface CheckedPage {
  hash: string;
  words: ReadWord[];
  /** By stroke key: the list words a flagged word's ink fits best. */
  suggestions?: Map<string, LexiconSuggestion | null>;
}

export class InkView extends TextFileView {
  /** The notebook on screen; a blank one until a file has loaded. */
  private doc: InkDocument;
  /** The note's Markdown outside the ink block: frontmatter, prose, text layer. */
  private noteBody = "";
  /** Whether the note may be saved over, and what to show while it may not. */
  private readonly guard = new LoadGuard();
  /** Let Obsidian hand synced files over whole instead of merging their ink blocks as text. */
  isPlaintext = false;

  /** True from `onOpen` to `onClose`, while the view's DOM exists. */
  private mounted = false;
  /** When the last "this notebook is read-only" notice showed, ms. */
  private readOnlyNoticeAt = 0;
  private surface: InkSurface | null = null;
  private toolbar: Toolbar | null = null;
  private companion: FloatingPenMenu | null = null;
  private writingControls: WritingControls | null = null;
  /** Latest Pencil tip in client px, including hover; the squeeze menu opens here. */
  private pencilTip: { x: number; y: number } | null = null;
  private sidebar: PageSidebar | null = null;
  /** The ⋯ panel, while open. */
  /** The keyboard shortcuts pop-up, while it shows. */
  private shortcuts: ShortcutsModal | null = null;
  /** The calculator plugin's listeners for calculator settings changed on the settings tab. */
  private readonly calculatorSettingsListeners = new Set<() => void>();
  /** The graph popped out of the calculator, floating over the notebook. */
  private graphWindow: GraphWindow | null = null;
  /** The transcription in progress, if any; `cancelled` is set by tapping its notice. */
  private transcription: { cancelled: boolean } | null = null;
  private pdfCache: PdfBackdropCache | null = null;
  /** The PDF pages' text, for the highlighter that snaps to it and for Copy text. */
  private pdfText: PdfTextCache | null = null;
  /** Whether this view holds a use of the shared PDF worker (`acquirePdfWorker`). */
  private pdfWorkerHeld = false;
  /** The search box's last query, for the next search. */
  /** A link's `#Page N`, until the pages it names have loaded. */
  private pendingSubpath: string | null = null;
  /** Back/Forward's page (0-based), until the pages have loaded. */
  private pendingPageIndex: number | null = null;
  /** A result of Obsidian's own search, to light up on its page once it shows (2.5). */
  private pendingSearch: { pageIndex: number; query: string } | null = null;
  /**
   * The file this leaf has put on its remembered page. A second load of the
   * same file (a sync touched it) keeps the reader where they are.
   */
  private restoredPath: string | null = null;
  private lastPageTimer = 0;
  /** The file whose data `setViewData` last loaded; `null` after `clear`. */
  private loadedPath: string | null = null;
  private backdrops: VaultBackdropRenderer | null = null;
  /** The same PDFs at thumbnail size, so the sidebar never asks for page-sized rasters. */
  private thumbBackdrops: VaultBackdropRenderer | null = null;
  /**
   * Compresses saves quickly, hands back what was read while nothing
   * changed, and keeps each page's JSON for the background save. Every
   * change to a page must reach it: {@link requestSaveOf} names the pages,
   * and `requestSave` (wrapped in the constructor) counts as all of them.
   */
  private readonly encoder = new DocumentEncoder();
  /** Saves with the main thread kept free (background-save.ts). */
  private readonly saver: BackgroundSaver;
  /** Obsidian's own `requestSave`, which says nothing about what changed. */
  private readonly saveRequest: () => void;
  /** Exact contents accepted for the currently loaded file. */
  private fileRevision: {
    file: TFile;
    contents: string;
    writing: string | null;
    conflict: boolean;
    saved: number;
    recovery: { generation: number; writing: Promise<void> } | null;
  } | null = null;
  private bodyEdits = 0;
  private fileWrites: Promise<unknown> = Promise.resolve();
  private unloadingDocument: InkDocument | null = null;
  /** The save cache was found to have missed a change (reported once). */
  private missedReported = false;
  /** Saves and PDF rasterising wait while the pen writes (write-hold.ts). */
  private readonly writeHold = new WriteHold();
  private quietTimer = 0;
  private images: VaultImageCache | null = null;
  /** The Ask AI conversation about this notebook, while it is open (see `askConversation`). */
  private askSession: AskConversation | null = null;
  private askFactory: AskConversationFactory | null = null;
  private askModal: AskAiModal | null = null;
  private readonly askChats = new Map<string, ChatRevision>();
  private readonly askFiles = new Set<string>();
  /** Ask in its sidebar, beside the page (the other layout is a window). */
  private chatPanel: AskChatPanel | null = null;
  /** The page sidebar was shut when a pinch opened the overview: shut it again after. */
  private sidebarForOverview = false;
  /** Recording, replay and audio transcription (0.5); see note-audio.ts. */
  private audio: NoteAudio | null = null;
  /** The current tool, colour, size and so on, shared with the toolbar and the surface. */
  private readonly toolState: ToolbarState;

  /** The text layer below the pages, while mounted. */
  private textPanel: TextPanel | null = null;
  /** Whether the text layer is open; outlives the DOM, so a reopened view keeps it. */
  private textPanelOpen = false;

  /** A page is being read on the device right now. */
  private deviceBusy = false;
  /**
   * Words read on each page, by page id, with the page hash they were read
   * at: what an underlined word's tap looks up (`checkWords`).
   */
  private readonly checkedWords = new Map<string, CheckedPage>();
  /** Each page's latest reading at its content hash, by page id. */
  private readonly pageReadings = new Map<string, PageWords>();
  /** The card of the underlined word last tapped, while it is open. */
  private wordPopover: WordPopover | null = null;
  /** Stops the gear's update mark following the plugin's check. */
  private unwatchUpdates: (() => void) | null = null;
  /** This view's handle for SDK plugins, while it is open. */
  pluginView: string | null = null;
  private penStart: { current: () => boolean; run: (job: PenStartJob) => void } | null = null;
  private penGesturePolicy: {
    current: () => boolean;
    decide: (context: PenGestureContext) => boolean;
  } | null = null;
  private eraserDab: {
    current: () => boolean;
    run: (job: EraserDabJob) => boolean;
  } | null = null;
  private eraserGesture: {
    current: () => boolean;
    run: (job: EraserGestureJob) => void;
  } | null = null;
  private shapePreset: {
    current: () => boolean;
    run: (job: ShapePresetJob) => void;
  } | null = null;
  private selectionGesture: {
    current: () => boolean;
    handler: SelectionGestureHandler;
  } | null = null;
  private rulerPointer: {
    current: () => boolean;
    handler: RulerPointerHandler;
  } | null = null;
  private pdfImporter: {
    current: () => boolean;
    handler: PdfImportHandler;
    dialogs: Set<{ close(): void }>;
  } | null = null;
  private pdfExporter: {
    current: () => boolean;
    handler: PdfExportHandler;
    dialogs: Set<ExportPdfModal>;
  } | null = null;
  /** Paints SDK plugins' overlays and decorations; null until the view opens. */
  private pluginLayer: PluginLayer | null = null;
  private unwatchPluginDecorations: (() => void) | null = null;
  private unwatchPluginToolbar: (() => void) | null = null;
  private unwatchCompanionPalettes: (() => void) | null = null;
  private readonly pluginOptionsUpdates = new Map<string, () => void>();
  private unwatchPluginPageActions: (() => void) | null = null;
  private unwatchPluginPageSelection: Disposable | null = null;
  private unwatchPluginEditingActions: Disposable | null = null;
  /** The wait before the page in view is checked for misread words. */
  private readonly wordCheckListeners = new Set<() => void>();
  private readonly wordCorrectionListeners = new Set<
    (index: number, ids: string[], at: { x: number; y: number }) => void
  >();
  private selectionReader: {
    active: () => boolean;
    read: (selection: SemanticSelection) => Promise<SemanticReading | undefined>;
    record: (edits: SemanticEdits) => void;
  } | null = null;
  private calculationTimer = 0;
  private pendingCalculation: { pageId: string; strokeId: string } | null = null;
  private readonly calculatedLines = new Set<string>();
  private readonly calculationVariables = new Map<string, Map<string, string>>();
  /** Pages read on the device this session, by key, at the hash they were read at. */
  private readonly deviceRead = new Map<string, string>();
  /** The pen is on the page. */
  private penIsDown = false;

  /** Whether the input debug overlay is on. */
  private showHud: boolean;

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: GoodObsidianPlugin,
  ) {
    super(leaf);
    // Any save asked for without naming pages may follow a change anywhere:
    // every page is serialised again (the save cache's conservative default).
    this.saveRequest = this.requestSave.bind(this);
    this.requestSave = () => {
      this.encoder.touchAll();
      this.saveRequest();
    };
    this.saver = new BackgroundSaver(
      this.encoder,
      {
        target: () => (this.file && !this.guard.locked ? { doc: this.doc, file: this.file } : null),
        body: () => this.syncedBody(),
        revision: () => this.contentRevision,
        write: (contents, revision) => this.writePrepared(contents, revision),
        writeNow: async () => {
          await this.writeFile();
        },
        penBusy: () => this.writeHold.writing(performance.now()),
      },
      // Loaded when first needed, as the recogniser's client is.
      async () =>
        typeof Worker === "undefined"
          ? null
          : (await import("./save-worker-client")).startSaveWorker(),
    );
    this.showHud = plugin.settings.debugHud;
    this.doc = this.blankNotebook();
    this.toolState = toolStateFrom(plugin.settings);
  }

  /** The plugin's settings, read afresh each time: the settings tab may change them. */
  private get settings(): GoodObsidianSettings {
    return this.plugin.settings;
  }

  /** A notebook with one blank page, at the paper width the settings ask for. */
  private blankNotebook(): InkDocument {
    return emptyDocument(this.settings.paperWidth);
  }

  getViewType(): string {
    return VIEW_TYPE_INK;
  }

  override getIcon(): string {
    return ICON_INK_VIEW;
  }

  override getDisplayText(): string {
    return this.file?.basename ?? "Notebook";
  }

  /** The note was renamed or moved: a header's `{title}` and the thumbnails follow. */
  override async onRename(file: TFile): Promise<void> {
    await super.onRename(file);
    this.surface?.setNotebookTitle(this.notebookTitle());
    this.updateSidebarRendering();
  }

  // --- Reading and writing the file ------------------------------------------

  /** What Obsidian writes to the file: the note rebuilt, unless its load was held. */
  getViewData(): string {
    const body = this.syncedBody();
    const missed = this.encoder.missed;
    const text = this.guard.contents(() => buildInkFile(body, this.doc, this.encoder));
    if (this.encoder.missed > missed && !this.missedReported) {
      this.missedReported = true;
      console.warn("FolioWorks: a page changed without telling the save cache; saved in full.");
    }
    return text;
  }

  /** The note's body, its links list brought up to date. */
  private syncedBody(): string {
    // The text block's links list follows the notebook's handwritten links,
    // so backlinks and the graph see them (FineNotes#20).
    this.noteBody = syncLinkIndex(this.noteBody, linkTargets(this.doc));
    // And its checklist follows the notebook's, for the Tasks plugin (2.5).
    this.noteBody = syncTaskIndex(this.noteBody, notebookTasks(this.doc));
    return this.noteBody;
  }

  /**
   * These pages changed (ids), or anything did when none are named: save,
   * and serialise only those pages again.
   */
  private requestSaveOf(pageIds?: readonly string[]): void {
    if (pageIds) this.encoder.touchIds(this.doc, pageIds);
    else this.encoder.touchAll();
    this.saveRequest();
  }

  /** Only the note's text around the ink changed: save it, with every page as cached. */
  private requestBodySave(): void {
    this.bodyEdits++;
    this.saveRequest();
  }

  private get contentRevision(): number {
    return this.encoder.edits + this.bodyEdits;
  }

  private preserveUnsaved(): Promise<void> | undefined {
    const revision = this.fileRevision;
    const generation = this.contentRevision;
    if (!revision || this.guard.locked || revision.saved === generation) return;
    if (revision.recovery?.generation === generation) return revision.recovery.writing;
    const writing = keepNotebookRecovery(
      this.app,
      revision,
      revision.file.path,
      this.getViewData(),
    );
    revision.recovery = { generation, writing };
    return writing;
  }

  private flagSaveConflict(): void {
    const revision = this.fileRevision;
    if (!revision || revision.conflict) return;
    revision.conflict = true;
    this.surface?.discardStalePen();
    new Notice(
      "FolioWorks: the notebook changed on disk. Local edits are kept in this view.",
      10000,
    );
  }

  /** Serialize writes in this view and compare contents inside the vault transaction. */
  private writeFile(prepared?: {
    contents: string;
    generation: number;
  }): Promise<"saved" | "stale" | "failed"> {
    const revision = this.fileRevision;
    const doc = this.doc;
    if (!revision || revision.file !== this.file || this.guard.locked || revision.conflict)
      return Promise.resolve("failed");
    const { contents, generation } = prepared ?? {
      contents: this.getViewData(),
      generation: this.contentRevision,
    };
    const current = () =>
      this.fileRevision === revision && this.file === revision.file && this.doc === doc;
    const save = async (): Promise<"saved" | "stale" | "failed"> => {
      if (!current() || revision.conflict) return "failed";
      if (generation !== this.contentRevision) return "stale";
      const cancelled = new Error("Stale notebook save");
      let unchanged = false;
      try {
        await this.app.vault.process(revision.file, (onDisk) => {
          if (!current() || revision.conflict) throw cancelled;
          if (onDisk !== revision.contents) {
            this.flagSaveConflict();
            throw cancelled;
          }
          if (generation !== this.contentRevision) throw cancelled;
          // Throwing also avoids touching the file on an unchanged save.
          if (contents === onDisk) {
            unchanged = true;
            throw cancelled;
          }
          revision.writing = contents;
          return contents;
        });
      } catch (error) {
        if (error !== cancelled) {
          new Notice(`FolioWorks: could not save the notebook (${errorMessage(error)}).`, 10000);
          return "failed";
        }
        if (!current() || revision.conflict) return "failed";
        if (!unchanged) return "stale";
      } finally {
        revision.writing = null;
      }
      revision.contents = contents;
      revision.saved = generation;
      return "saved";
    };
    const result = this.fileWrites.then(save, save);
    this.fileWrites = result;
    return result;
  }

  private async writePrepared(contents: string, generation: number): Promise<void> {
    const revision = this.fileRevision;
    const result = await this.writeFile({ contents, generation });
    if (
      result !== "failed" &&
      this.fileRevision === revision &&
      revision?.saved !== this.contentRevision &&
      this.unloadingDocument !== this.doc
    )
      this.saveRequest();
  }

  /** Obsidian read the file (on open, or because it changed on disk). */
  setViewData(data: string, clear: boolean): void {
    const revision = this.fileRevision;
    if (!clear && revision && revision.file === this.file) {
      if (data === revision.contents) {
        if (revision.conflict) {
          revision.conflict = false;
          if (revision.saved !== this.contentRevision) this.saveRequest();
        }
        return;
      }
      if (data === revision.writing) return;
      if (revision.saved !== this.contentRevision) {
        this.flagSaveConflict();
        return;
      }
    }
    void this.preserveUnsaved();
    const began = performance.now();
    this.loadViewData(data);
    const kb = Math.round(data.length / 1024);
    this.plugin.startup.timed(`notebook loaded, ${kb} KB`, performance.now() - began);
  }

  private loadViewData(data: string): void {
    this.saver.supersede();
    this.writeHold.saved();
    this.surface?.discardStalePen();
    this.unloadingDocument = null;
    this.fileRevision = this.file
      ? {
          file: this.file,
          contents: data,
          writing: null,
          conflict: false,
          saved: this.contentRevision,
          recovery: null,
        }
      : null;
    this.askModal?.close();
    this.chatPanel?.close();
    this.askSession?.dispose();
    this.askSession = null;
    const { body, doc, payload, json } = parseInkFile(data, this.settings.paperWidth);
    const held = this.guard.admit({
      text: data,
      bytesOnDisk: this.file?.stat.size ?? 0,
      decoded: doc !== null,
    });
    if (held) new Notice(HELD_LOAD_NOTICE, 10000);
    this.noteBody = body;
    this.doc = doc ?? this.blankNotebook();
    this.calculationVariables.clear();
    this.calculatedLines.clear();
    if (doc && payload !== undefined && !held) this.encoder.remember(payload, json);
    // Files it points at that moved while it was closed (#14), and notes
    // its links lead to that Obsidian renamed in the links list.
    if (doc && !held && this.relinkDoc() + this.adoptRenamedLinks(body) > 0) this.requestSave();
    // Ticks made in the note (the Tasks plugin) since the notebook wrote it.
    if (doc && !held) this.adoptTicks(body);
    this.loadedPath = this.file?.path ?? null;
    this.textPanel?.load(body);
    if (this.textPanel) this.textPanel.field.readOnly = this.guard.locked;
    if (!this.mounted) return;
    this.showDocument();
    this.matchPdfResolution();
    // A recording still running here means the file changed underneath
    // it: it stops, and joins the document now shown.
    this.audio?.documentReplaced();
    this.applyPendingPage();
    // Another notebook, or this one changed on disk: read what is unread.
    this.deviceRead.clear();
  }

  /** Relink this note's paths from the plugin's log of moved files; how many changed. */
  private relinkDoc(): number {
    if (this.guard.locked) return 0;
    const log = this.plugin.fileMoves.log();
    if (log.length === 0) return 0;
    const relinked = relinkDocument(this.doc, (path) => this.plugin.fileMoves.relink(path, log));
    // Paths rewritten in place, on any page: nothing else can tell the save cache.
    if (relinked > 0) this.encoder.touchAll();
    return relinked;
  }

  /**
   * Take the targets Obsidian rewrote in the note's links list (a note or
   * heading renamed, with its links updated) into the notebook itself, so a
   * tap still opens them and the next save keeps them; how many changed.
   */
  private adoptRenamedLinks(body: string): number {
    if (this.guard.locked) return 0;
    const renames = renamedLinkTargets(readTextSection(body), linkTargets(this.doc));
    const renamed = renameLinkTargets(this.doc, renames);
    // Targets rewritten in place, on any page: nothing else can tell the save cache.
    if (renamed > 0) this.encoder.touchAll();
    return renamed;
  }

  /**
   * Take ticks made in the note's checklist since the notebook wrote it (by
   * the Tasks plugin, or by hand) into the notebook, and save them in.
   */
  private adoptTicks(body: string): void {
    if (this.guard.locked) return;
    const pages = adoptTaskStates(this.doc, body);
    if (pages.length > 0) this.requestSaveOf(pages);
  }

  /**
   * Files this note points at were moved or renamed (#14): point at their
   * new places, repaint, and save. Also after undo and redo, which can bring
   * back a page background or picture recorded before the move.
   */
  relinkMovedFiles(notify = true): boolean {
    if (this.relinkDoc() === 0) return false;
    this.sidebar?.setDocument(this.doc);
    this.sidebar?.invalidate();
    this.surface?.repaint();
    this.audio?.syncChrome();
    this.requestSave();
    if (notify) this.pluginDocumentChanged(undefined, "edit");
    return true;
  }

  /** Hand the current notebook to everything that shows it. */
  private showDocument(): void {
    // Invalidate old handles before replacing the surface, then bind new views to the new document.
    if (this.pluginView !== null) this.pluginDocumentEpoch += 1;
    this.surface?.setDocument(this.doc);
    this.pluginRevision = 0;
    this.pluginKnownPages = [...this.doc.pages];
    if (this.pluginView !== null)
      this.pluginKnownPages.forEach((_, index) =>
        this.pluginPageAt(this.pluginView!, this.pluginDocumentEpoch, index),
      );
    if (this.pluginView !== null) this.plugin.pluginViewDocumentChanged(this.pluginView);
    this.publishPluginReload();
    this.sidebar?.setDocument(this.doc);
    this.syncSingle();
  }

  /**
   * The leaf moves on to another file. A held load stays held until that
   * file's data arrives: `setViewData` is the only thing that judges a read.
   */
  clear(): void {
    void this.preserveUnsaved();
    // The page this file was left on, before its document goes.
    this.recordLastPage();
    this.restoredPath = null;
    this.loadedPath = null;
    // The worker holds this notebook's pages: let it go with them.
    this.saver.stop();
    this.fileRevision = null;
    this.unloadingDocument = null;
    this.writeHold.saved();
    this.surface?.discardStalePen();
    this.noteBody = "";
    this.doc = this.blankNotebook();
    if (!this.mounted) return;
    this.showDocument();
    this.audio?.documentReplaced();
  }

  // --- SDK plugins ------------------------------------------------------------
  //
  // Generic adapters between this view and the plugin host's services: no
  // plugin is named here. See docs/architecture/PLUGIN_SDK_SPEC.md.

  private mountPluginLayer(): void {
    const surface = this.surface;
    const view = this.pluginView;
    if (!surface || view === null) return;
    this.pluginLayer = new PluginLayer(
      (aboveContent) => surface.createOverlayCanvas(aboveContent),
      surface.element,
      this.plugin.pluginLayers,
      view,
      () => surface.screenGeometry(),
    );
    this.unwatchPluginDecorations = this.plugin.pluginLayers.subscribe(view, () =>
      this.sidebar?.invalidate(),
    );
  }

  /** Write with a plugin drawing tool's settings, as picking a saved pen does. */
  applyPluginPen(settings: DrawingSettings): void {
    this.toolbar?.applySavedPen(
      { type: settings.pen, color: settings.color, size: mmToPage(settings.widthMm) },
      -1,
    );
  }

  /** Whether the pen in hand is exactly `settings`. */
  holdsPluginPen(settings: DrawingSettings): boolean {
    const state = this.toolState;
    return (
      (state.tool === "pen" || state.tool === "highlighter") &&
      state.penType === settings.pen &&
      state.color.toLowerCase() === settings.color &&
      Math.abs(state.size - mmToPage(settings.widthMm)) < 1e-6
    );
  }

  readPluginRuler(): RulerSnapshot | null {
    const surface = this.surface;
    return surface ? { visible: surface.rulerVisible, settings: surface.rulerSettings } : null;
  }

  setPluginRulerVisible(visible: boolean): void {
    const surface = this.surface;
    if (!surface) throw new Error("No ruler in this view");
    if (surface.rulerVisible !== visible) surface.toggleRuler();
    this.toolbar?.setRulerActive(visible);
  }

  configurePluginRuler(settings: RulerSettings): void {
    const surface = this.surface;
    if (!surface) throw new Error("No ruler in this view");
    surface.setRulerSettings(settings);
    this.plugin.saveRulerSettings(settings);
  }

  readPluginSelectionMode(): SelectionMode | null {
    if (!this.surface) return null;
    return lassoModeOf(this.toolState.lassoMode);
  }

  isPluginNativeToolActive(tool: NativeTool): boolean | null {
    if (!this.surface) return null;
    return tool === "pen"
      ? this.toolState.tool === "pen" || this.toolState.tool === "highlighter"
      : this.toolState.tool === tool;
  }

  selectPluginNativeTool(tool: NativeTool): void {
    if (!this.surface) throw new Error("No tools in this view");
    if (tool === "pen") {
      if (!this.toolbar) throw new Error("No pen in this view");
      this.toolbar.changePluginPen({ kind: "select-main" });
      return;
    }
    if (this.toolState.tool === tool) return;
    this.toolState.tool = tool;
    this.surface.setTool(tool);
    if (tool === "text") this.plugin.offerTextHint(this.surface);
    this.toolbar?.setState(this.toolState);
  }

  releasePluginNativeTool(tool: NativeTool): void {
    if (!this.surface) throw new Error("No tools in this view");
    if (!this.isPluginNativeToolActive(tool)) return;
    const next =
      tool !== "pen" && this.isToolAvailable("pen")
        ? this.toolState.penType === "highlighter"
          ? "highlighter"
          : "pen"
        : tool !== "select" && this.isToolAvailable("select")
          ? "select"
          : tool !== "laser" && this.isToolAvailable("laser")
            ? "laser"
            : "select";
    this.toolState.tool = next;
    this.surface.setTool(next);
    this.toolbar?.setState(this.toolState);
  }

  registerPenStart(current: () => boolean, run: (job: PenStartJob) => void): Disposable {
    const binding = { current, run };
    const surface = this.surface;
    const document = this.doc;
    this.penStart = binding;
    return {
      dispose: () => {
        if (this.penStart !== binding) return;
        this.penStart = null;
        if (
          surface &&
          this.surface === surface &&
          this.doc === document &&
          surface.document === document
        ) {
          surface.finishPluginPen();
        }
      },
    };
  }

  registerPenGesturePolicy(
    current: () => boolean,
    decide: (context: PenGestureContext) => boolean,
  ): Disposable {
    const binding = { current, decide };
    this.penGesturePolicy = binding;
    return {
      dispose: () => {
        if (this.penGesturePolicy === binding) this.penGesturePolicy = null;
      },
    };
  }

  registerEraserDab(current: () => boolean, run: (job: EraserDabJob) => boolean): Disposable {
    const binding = { current, run };
    this.eraserDab = binding;
    return {
      dispose: () => {
        if (this.eraserDab !== binding) return;
        this.eraserDab = null;
        this.surface?.cancelPluginEraser();
      },
    };
  }

  registerEraserGesture(current: () => boolean, run: (job: EraserGestureJob) => void): Disposable {
    const binding = { current, run };
    this.eraserGesture = binding;
    return {
      dispose: () => {
        if (this.eraserGesture !== binding) return;
        this.eraserGesture = null;
        this.surface?.cancelPluginEraser();
      },
    };
  }

  registerShapePreset(current: () => boolean, run: (job: ShapePresetJob) => void): Disposable {
    const binding = { current, run };
    this.shapePreset = binding;
    return {
      dispose: () => {
        if (this.shapePreset !== binding) return;
        this.shapePreset = null;
        this.surface?.cancelPluginShape();
      },
    };
  }

  registerSelectionGesture(current: () => boolean, handler: SelectionGestureHandler): Disposable {
    const binding = { current, handler };
    this.selectionGesture = binding;
    return {
      dispose: () => {
        if (this.selectionGesture !== binding) return;
        this.selectionGesture = null;
        this.surface?.cancelPluginSelection();
      },
    };
  }

  registerRulerPointer(current: () => boolean, handler: RulerPointerHandler): Disposable {
    const binding = { current, handler };
    this.rulerPointer = binding;
    return {
      dispose: () => {
        if (this.rulerPointer !== binding) return;
        this.rulerPointer = null;
        this.surface?.cancelPluginRulerPointer();
      },
    };
  }

  readPluginPen(): PenSnapshot | null {
    return this.surface && this.toolbar ? this.toolbar.readPluginPen() : null;
  }

  changePluginPen(change: PenChange): void {
    if (!this.surface || !this.toolbar) throw new Error("No pen in this view");
    this.toolbar.changePluginPen(change);
  }

  readPluginShape(): ShapeSnapshot | null {
    return this.surface && this.toolbar ? this.toolbar.readPluginShape() : null;
  }

  changePluginShape(change: ShapeChange): void {
    if (!this.surface || !this.toolbar) throw new Error("No shape tool in this view");
    this.toolbar.changePluginShape(change);
  }

  pickPluginShapeColor(done: (color: string | null) => void): void {
    if (!this.surface || !this.toolbar) throw new Error("No shape tool in this view");
    this.toolbar.pickPluginShapeColor(done);
  }

  readPluginText(): TextSnapshot | null {
    return this.surface && this.toolbar ? this.toolbar.readPluginText() : null;
  }

  changePluginText(change: TextChange): void {
    if (!this.surface || !this.toolbar) throw new Error("No text tool in this view");
    this.toolbar.changePluginText(change);
  }

  previewPluginTextSize(size: number | null): void {
    if (!this.surface) throw new Error("No text tool in this view");
    this.surface.previewTextSize(size);
  }

  pickPluginTextColor(done: (color: string | null) => void): void {
    if (!this.surface || !this.toolbar) throw new Error("No text tool in this view");
    this.toolbar.pickPluginTextColor(done);
  }

  private updatePluginTextTarget(style: TextSnapshot["style"] | null): void {
    const toolbar = this.toolbar;
    if (!toolbar) return;
    const hadTarget = toolbar.hasTextTarget;
    toolbar.setTextTarget(style);
    if (!style && hadTarget && this.toolState.tool !== "text") {
      toolbar.closePluginPopover("text/button");
      return;
    }
    const refresh = this.pluginOptionsUpdates.get("text/button");
    if (refresh) refresh();
    else if (style && !hadTarget && toolbar.pluginOptionsAnchor("text/button"))
      this.plugin.pluginToolbar.get("text/button")?.showOptions?.(this.pluginView);
  }

  setPluginSelectionMode(mode: SelectionMode): void {
    if (!this.surface) throw new Error("No selection tool in this view");
    this.toolState.lassoMode = mode;
    this.surface.refreshLassoChrome();
    this.plugin.saveLasso(mode, lassoFilterOf(this.toolState.lassoFilter));
    this.toolbar?.syncActive();
  }

  readPluginEraser(): EraserSnapshot | null {
    if (!this.surface) return null;
    const size = eraserSizeFor(this.toolState);
    const scale = this.surface.sizePreviewScales().eraser;
    return {
      mode: eraserModeFor(this.toolState),
      size,
      filter: eraserFilterFor(this.toolState),
      quickSizes: quickEraserSizes(size),
      presets: ERASER_SIZES,
      stops: eraserStops(),
      defaultSize: DEFAULT_ERASER_SIZE,
      previewScale: Number.isFinite(scale) && scale > 0 ? scale : 1,
    };
  }

  setPluginEraserMode(mode: EraserMode): void {
    if (!this.surface) throw new Error("No eraser in this view");
    this.toolState.eraserMode = mode;
    this.plugin.saveEraser(mode, eraserSizeFor(this.toolState));
    if (this.toolState.tool === "eraser") this.toolbar?.setState(this.toolState);
    else this.toolbar?.syncActive();
  }

  setPluginEraserSize(size: number): void {
    if (!this.surface) throw new Error("No eraser in this view");
    const clamped = clampEraserSize(size);
    this.toolState.eraserSize = clamped;
    this.plugin.saveEraser(eraserModeFor(this.toolState), clamped);
    this.toolbar?.syncActive();
  }

  setPluginEraserFilter(filter: EraserFilter): void {
    if (!this.surface) throw new Error("No eraser in this view");
    this.toolState.eraserFilter = filter;
    this.plugin.saveEraserFilter(filter);
  }

  private readonly pluginPageHandles = new WeakMap<
    Page,
    { view: string; epoch: number; id: string }
  >();
  private pluginPageCount = 0;
  private pluginDocumentEpoch = 0;
  private pluginRevision = 0;
  private pluginKnownPages: Page[] = [];
  private readonly pluginSectionHandles = new WeakMap<
    PageSection,
    { view: string; epoch: number; id: string }
  >();
  private pluginSectionCount = 0;
  private readonly pluginTextHandles = new WeakMap<
    TextBoxElement,
    { view: string; epoch: number; id: string }
  >();
  private pluginTextCount = 0;

  currentPluginPage(view: string, epoch: number): PluginPageSnapshot | null {
    const surface = this.surface;
    return surface ? this.pluginPageAt(view, epoch, surface.currentPage) : null;
  }

  pluginDocumentSnapshot(view: string, epoch: number): DocumentSnapshot | null {
    const surface = this.surface;
    if (
      !surface ||
      surface.document !== this.doc ||
      view !== this.pluginView ||
      epoch !== this.pluginDocumentEpoch
    )
      return null;
    return {
      version: 1,
      revision: this.pluginRevision,
      pages: surface.document.pages.map((_, index) => this.pluginPageAt(view, epoch, index)!),
    };
  }

  inspectPluginPage(view: string, epoch: number, id: string): PageInspection | null {
    if (!this.pluginDocumentSnapshot(view, epoch)) return null;
    const index = this.pluginPageIndex(view, epoch, id);
    const page = this.surface?.document.pages[index];
    const snapshot = this.pluginPageAt(view, epoch, index);
    if (!page || !snapshot) return null;
    return {
      version: 1,
      page: snapshot,
      geometry: { ...page.geometry },
      cover: isCoverRuling(page.backdrop.kind),
      strokes: page.strokes.length,
      images: page.images.length,
      tables: page.tables?.length ?? 0,
      graphs: page.graphs?.length ?? 0,
      comments: page.comments?.length ?? 0,
      sections:
        page.sections?.flatMap((section) => {
          const item = this.pluginSectionAt(view, epoch, index, section);
          return item ? [item] : [];
        }) ?? [],
      textBoxes: page.textBoxes.map((box) => ({
        id: this.pluginTextBoxId(view, epoch, box),
        text: box.text,
        x: box.x,
        y: box.y,
        width: box.w,
        fontSize: box.fontSize,
        color: box.color,
      })),
    };
  }

  private pluginTextBoxId(view: string, epoch: number, box: TextBoxElement): string {
    let handle = this.pluginTextHandles.get(box);
    if (!handle || handle.view !== view || handle.epoch !== epoch) {
      handle = { view, epoch, id: `${view}/text-${++this.pluginTextCount}` };
      this.pluginTextHandles.set(box, handle);
    }
    return handle.id;
  }

  choosePluginPageTransfer(
    view: string,
    epoch: number,
    ids: readonly string[],
    onClose: () => void,
  ): Disposable | { code: "InvalidInput" | "Unsupported"; message: string } {
    if (!this.pluginDocumentSnapshot(view, epoch))
      return { code: "InvalidInput", message: "The notebook has moved on." };
    const indexes = ids.map((id) => this.pluginPageIndex(view, epoch, id));
    if (indexes.some((index) => index < 0))
      return { code: "InvalidInput", message: "A selected page no longer exists." };
    const modal = this.chooseNotebookFor(indexes, onClose);
    if (!modal) return { code: "Unsupported", message: "Page transfer is unavailable now." };
    return { dispose: () => modal.close() };
  }

  editPluginPages(
    view: string,
    epoch: number,
    request: {
      operation: "move-start" | "move-end" | "move-gap" | "duplicate" | "bookmark" | "delete";
      pages: readonly string[];
      expectedRevision: number;
      gap?: number;
    },
  ): ReturnType<NonNullable<DocumentPorts["editPages"]>> {
    const snapshot = this.pluginDocumentSnapshot(view, epoch);
    const surface = this.surface;
    if (!snapshot || !surface)
      return { code: "InvalidInput", message: "The notebook has moved on." };
    if (snapshot.revision !== request.expectedRevision)
      return { code: "Conflict", message: "The notebook changed since this edit was prepared." };
    if (this.guard.locked || isReadOnly(surface.document))
      return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (surface.exploring)
      return { code: "Unsupported", message: "Finish graph exploration before editing." };
    const indexes = request.pages.map((id) => this.pluginPageIndex(view, epoch, id));
    if (indexes.some((index) => index < 0) || new Set(indexes).size !== indexes.length)
      return { code: "InvalidInput", message: "A selected page no longer exists." };
    const pages = indexes.map((index) => surface.document.pages[index]);
    const count = surface.document.pages.length;
    let command: Command | null = null;
    switch (request.operation) {
      case "move-start":
      case "move-end":
      case "move-gap": {
        if (surface.document.single || this.isPractice)
          return { code: "Unsupported", message: "This notebook cannot reorder pages." };
        const gap =
          request.operation === "move-start"
            ? 0
            : request.operation === "move-end"
              ? count
              : request.gap;
        if (typeof gap !== "number" || !Number.isSafeInteger(gap) || gap < 0 || gap > count)
          return { code: "InvalidInput", message: "Invalid page drop position." };
        if (!isNoOpBlockMove(count, indexes, gap)) command = new MovePages(pages, gap);
        break;
      }
      case "duplicate":
        if (surface.document.single || this.isPractice)
          return { code: "Unsupported", message: "This notebook cannot duplicate pages." };
        command = new DuplicatePages(pages);
        break;
      case "bookmark": {
        const bookmarked = !pages.every((page) => page.bookmarked === true);
        command = new CompositeCommand(
          bookmarked ? "Bookmark pages" : "Remove bookmarks",
          pages.map((page) => new SetPageBookmark(page, bookmarked)),
        );
        break;
      }
      case "delete":
        if (pages.length >= count)
          return { code: "Unsupported", message: "A notebook must keep one page." };
        command = new RemovePages(pages);
        break;
      default:
        return { code: "InvalidInput", message: "Unknown page edit." };
    }
    if (!command) return { version: 1, revision: snapshot.revision, changedPages: [] };
    surface.applyCommand(command);
    const added =
      command instanceof DuplicatePages
        ? command.added.flatMap((page) => {
            const index = surface.document.pages.indexOf(page);
            return index < 0 ? [] : [this.pluginPageAt(view, epoch, index)!.id];
          })
        : [];
    this.sidebar?.flush();
    this.requestSave();
    return {
      version: 1,
      revision: snapshot.revision + 1,
      changedPages: [...request.pages, ...added],
    };
  }

  commitPluginDocument(
    view: string,
    epoch: number,
    request: { label: string; expectedRevision: number; intents: readonly DocumentEditIntent[] },
  ): ReturnType<NonNullable<DocumentPorts["commit"]>> {
    const snapshot = this.pluginDocumentSnapshot(view, epoch);
    const surface = this.surface;
    if (!snapshot || !surface)
      return { code: "InvalidInput", message: "The notebook has moved on." };
    if (snapshot.revision !== request.expectedRevision)
      return { code: "Conflict", message: "The notebook changed since this edit was prepared." };
    if (this.guard.locked || isReadOnly(surface.document))
      return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (surface.exploring)
      return { code: "Unsupported", message: "Finish graph exploration before editing." };

    const commands: Command[] = [];
    const changed = new Set<string>();
    const addedPages: Page[] = [];
    const editedTextBoxes = new Set<TextBoxElement>();
    let nextTextId = Number(nextElementId(surface.document, "t").slice(1));
    for (const intent of request.intents) {
      if (!intent || typeof intent !== "object")
        return { code: "InvalidInput", message: "Invalid document edit intent." };
      const target = intent.kind === "add-page" ? intent.after : intent.page;
      if (typeof target !== "string" || !target)
        return { code: "InvalidInput", message: "Invalid page handle." };
      const index = this.pluginPageIndex(view, epoch, target);
      const page = surface.document.pages[index];
      if (!page) return { code: "InvalidInput", message: "The page no longer exists." };
      const previousCount = commands.length;
      switch (intent.kind) {
        case "bookmark":
          if (typeof intent.bookmarked !== "boolean")
            return { code: "InvalidInput", message: "Invalid bookmark value." };
          if ((page.bookmarked === true) !== intent.bookmarked)
            commands.push(new SetPageBookmark(page, intent.bookmarked));
          break;
        case "set-page-title":
          if (
            intent.title !== null &&
            (typeof intent.title !== "string" || normalizePageTitle(intent.title) === undefined)
          )
            return { code: "InvalidInput", message: "Invalid page title." };
          if (
            (page.title ?? null) !==
            (intent.title === null ? null : normalizePageTitle(intent.title))
          )
            commands.push(new SetPageTitle(page, intent.title));
          break;
        case "set-page-tab":
          if (typeof intent.tabbed !== "boolean")
            return { code: "InvalidInput", message: "Invalid page tab." };
          if (surface.document.single === true || this.isPractice)
            return { code: "Unsupported", message: "This page cannot have a tab." };
          if ((page.tab !== undefined) !== intent.tabbed)
            commands.push(
              new SetPageTab(page, intent.tabbed ? nextTabColor(surface.document) : null),
            );
          break;
        case "add-page": {
          if (surface.document.single === true || this.isPractice)
            return { code: "Unsupported", message: "This notebook cannot add pages." };
          if (addedPages.length > 0)
            return { code: "InvalidInput", message: "Add one page per edit batch." };
          const insert = pageToInsertAfter(surface.document, index);
          if (!insert) return { code: "InvalidInput", message: "The page no longer exists." };
          addedPages.push(insert.page);
          commands.push(new AddPage(insert.index, insert.page));
          break;
        }
        case "set-text": {
          if (surface.editingText)
            return { code: "Unsupported", message: "Finish typing before editing a text box." };
          if (
            typeof intent.textBox !== "string" ||
            typeof intent.text !== "string" ||
            intent.text.length > 10_000
          )
            return { code: "InvalidInput", message: "Invalid text box edit." };
          const box = page.textBoxes.find((candidate) => {
            const handle = this.pluginTextHandles.get(candidate);
            return handle?.view === view && handle.epoch === epoch && handle.id === intent.textBox;
          });
          if (!box || editedTextBoxes.has(box))
            return { code: "InvalidInput", message: "The text box is unavailable or repeated." };
          editedTextBoxes.add(box);
          if (box.text !== intent.text) commands.push(new SetTextBoxOnPage(page, box, intent.text));
          break;
        }
        case "add-text":
          if (
            typeof intent.text !== "string" ||
            intent.text.length > 10_000 ||
            !Number.isFinite(intent.x) ||
            !Number.isFinite(intent.y) ||
            !Number.isFinite(intent.width) ||
            !Number.isFinite(intent.fontSize) ||
            intent.x < 0 ||
            intent.y < 0 ||
            intent.width <= 0 ||
            intent.x + intent.width > page.geometry.width ||
            intent.y > page.geometry.height ||
            intent.fontSize < 1 ||
            intent.fontSize > 200 ||
            typeof intent.color !== "string" ||
            !/^#[0-9a-fA-F]{6}$/.test(intent.color)
          )
            return { code: "InvalidInput", message: "Invalid text box." };
          commands.push(
            new AddTextBoxToPage(page, {
              id: `t${nextTextId++}`,
              x: intent.x,
              y: intent.y,
              w: intent.width,
              text: intent.text,
              fontSize: intent.fontSize,
              color: intent.color,
            }),
          );
          break;
        default:
          return { code: "InvalidInput", message: "Unknown document edit intent." };
      }
      if (commands.length > previousCount) changed.add(target);
    }
    if (commands.length > 0) {
      surface.applyCommand(new AtomicDocumentCommand(request.label, commands));
      for (const page of addedPages) {
        const index = surface.document.pages.indexOf(page);
        if (index >= 0) changed.add(this.pluginPageAt(view, epoch, index)!.id);
      }
    }
    return {
      version: 1,
      revision: request.expectedRevision + (commands.length > 0 ? 1 : 0),
      changedPages: commands.length > 0 ? [...changed] : [],
    };
  }

  undoPluginDocument(
    view: string,
    epoch: number,
    redo: boolean,
  ): { code: "ReadOnly" | "Unsupported"; message: string } | null {
    if (!this.pluginDocumentSnapshot(view, epoch) || !this.surface)
      return { code: "Unsupported", message: "No notebook is available." };
    if (this.guard.locked || isReadOnly(this.surface.document))
      return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (!(redo ? this.surface.canRedo : this.surface.canUndo))
      return { code: "Unsupported", message: "There is no history step." };
    if (redo) this.surface.redo();
    else this.surface.undo();
    return null;
  }

  private publishPluginEvent(event: DocumentEvent): void {
    if (this.pluginView !== null)
      this.plugin.pluginDocumentEvents.publish(this.pluginView, this.pluginDocumentEpoch, event);
  }

  private publishPluginReload(): void {
    if (this.pluginView === null) return;
    const snapshot = this.pluginDocumentSnapshot(this.pluginView, this.pluginDocumentEpoch);
    if (snapshot)
      this.publishPluginEvent({
        version: 1,
        kind: "document.changed",
        revision: snapshot.revision,
        pages: snapshot.pages.map((page) => page.id),
        cause: "reload",
      });
  }

  private pluginDocumentChanged(
    pages: readonly string[] | undefined,
    cause: "edit" | "undo" | "redo",
  ): void {
    const view = this.pluginView;
    const surface = this.surface;
    if (view === null || !surface) return;
    const before = this.pluginKnownPages;
    const after = surface.document.pages;
    this.pluginRevision += 1;
    const revision = this.pluginRevision;
    const handles = after.map(
      (_, index) => this.pluginPageAt(view, this.pluginDocumentEpoch, index)!.id,
    );
    const changed = pages
      ? after.flatMap((page, index) => (pages.includes(page.id) ? [handles[index]] : []))
      : handles;
    this.pluginKnownPages = [...after];
    const events: DocumentEvent[] = [
      { version: 1, kind: "document.changed", revision, pages: changed, cause },
    ];
    for (const [index, page] of before.entries()) {
      const next = after.indexOf(page);
      const id = this.pluginPageHandles.get(page)?.id;
      if (!id) continue;
      if (next < 0) events.push({ version: 1, kind: "page.removed", revision, page: id, index });
      else if (next !== index)
        events.push({
          version: 1,
          kind: "page.moved",
          revision,
          page: id,
          index: next,
          previousIndex: index,
        });
    }
    for (const [index, page] of after.entries())
      if (!before.includes(page))
        events.push({ version: 1, kind: "page.added", revision, page: handles[index], index });
    this.plugin.pluginDocumentEvents.publishMany(view, this.pluginDocumentEpoch, events);
  }

  pluginPageAt(view: string, epoch: number, index: number): PluginPageSnapshot | null {
    const page = this.surface?.document.pages[index];
    if (!page) return null;
    let handle = this.pluginPageHandles.get(page);
    if (!handle || handle.view !== view || handle.epoch !== epoch) {
      handle = { view, epoch, id: `${view}/page-${++this.pluginPageCount}` };
      this.pluginPageHandles.set(page, handle);
    }
    return {
      id: handle.id,
      index,
      count: this.surface?.document.pages.length ?? 0,
      canReorder: this.surface?.document.single !== true && !this.isPractice,
      canDuplicate: this.surface?.document.single !== true && !this.isPractice,
      bookmarked: page.bookmarked === true,
      ...(page.title !== undefined ? { title: page.title } : {}),
      canBookmark: true,
      tabbed: page.tab !== undefined,
      canTab: this.surface?.document.single !== true && !this.isPractice,
      canAdd: this.surface?.document.single !== true && !this.isPractice,
      canChangeTemplate:
        !this.isPractice && (page.backdrop.kind === "pdf" || !isCoverRuling(page.backdrop.kind)),
      canChangeCover:
        !this.isPractice && page.backdrop.kind !== "pdf" && isCoverRuling(page.backdrop.kind),
    };
  }

  pluginSectionAt(view: string, epoch: number, index: number, section: PageSection) {
    const page = this.surface?.document.pages[index];
    if (!page?.sections?.includes(section)) return null;
    let handle = this.pluginSectionHandles.get(section);
    if (!handle || handle.view !== view || handle.epoch !== epoch) {
      handle = { view, epoch, id: `${view}/section-${++this.pluginSectionCount}` };
      this.pluginSectionHandles.set(section, handle);
    }
    return { id: handle.id, title: section.title };
  }

  setPluginPageBookmark(
    view: string,
    epoch: number,
    id: string,
    bookmarked: boolean,
  ): ReturnType<DocumentPorts["setPageBookmark"]> {
    const surface = this.surface;
    const index = this.pluginPageIndex(view, epoch, id);
    const page = surface?.document.pages[index];
    if (!surface || !page) {
      return { code: "InvalidInput", message: "The page no longer exists." };
    }
    if (this.guard.locked) return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (isReadOnly(surface.document)) {
      return {
        code: "ReadOnly",
        message:
          "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      };
    }
    if ((page.bookmarked === true) === bookmarked) return null;
    surface.applyCommand(new SetPageBookmark(page, bookmarked));
    this.requestSave();
    return null;
  }

  copyPluginPageLink(
    view: string,
    epoch: number,
    id: string,
  ): ReturnType<DocumentPorts["copyPageLink"]> {
    const index = this.pluginPageIndex(view, epoch, id);
    if (index < 0) return { code: "InvalidInput", message: "The page no longer exists." };
    this.copyPageLink(index);
    return null;
  }

  setPluginPageTab(
    view: string,
    epoch: number,
    id: string,
    tabbed: boolean,
  ): ReturnType<DocumentPorts["setPageTab"]> {
    const surface = this.surface;
    const page = surface?.document.pages[this.pluginPageIndex(view, epoch, id)];
    if (!surface || !page) return { code: "InvalidInput", message: "The page no longer exists." };
    if (this.guard.locked) return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (isReadOnly(surface.document))
      return {
        code: "ReadOnly",
        message:
          "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      };
    if (surface.document.single === true || this.isPractice)
      return { code: "Unsupported", message: "This page cannot have a tab." };
    if ((page.tab !== undefined) === tabbed) return null;
    surface.applyCommand(new SetPageTab(page, tabbed ? nextTabColor(surface.document) : null));
    this.requestSave();
    return null;
  }

  private pluginPageIndex(view: string, epoch: number, id: string): number {
    return (
      this.surface?.document.pages.findIndex((candidate) => {
        const handle = this.pluginPageHandles.get(candidate);
        return handle?.view === view && handle.epoch === epoch && handle.id === id;
      }) ?? -1
    );
  }

  clearPluginPage(view: string, epoch: number, id: string): ReturnType<DocumentPorts["clearPage"]> {
    const surface = this.surface;
    const page = surface?.document.pages[this.pluginPageIndex(view, epoch, id)];
    if (!surface || !page) return { code: "InvalidInput", message: "The page no longer exists." };
    if (this.guard.locked) return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (isReadOnly(surface.document))
      return {
        code: "ReadOnly",
        message:
          "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      };
    if (page.strokes.length === 0) return null;
    surface.applyCommand(new ClearPage(page));
    this.requestSave();
    return null;
  }

  movePluginPage(
    view: string,
    epoch: number,
    id: string,
    direction: "up" | "down",
  ): ReturnType<DocumentPorts["movePage"]> {
    const surface = this.surface;
    const index = this.pluginPageIndex(view, epoch, id);
    if (!surface || index < 0)
      return { code: "InvalidInput", message: "The page no longer exists." };
    if (this.guard.locked) return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (isReadOnly(surface.document))
      return {
        code: "ReadOnly",
        message:
          "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      };
    const to = index + (direction === "up" ? -1 : 1);
    if (
      surface.document.single === true ||
      this.isPractice ||
      to < 0 ||
      to >= surface.document.pages.length
    )
      return { code: "Unsupported", message: "The page cannot be moved in that direction." };
    surface.applyCommand(new MovePage(index, to));
    surface.goToPage(to, true);
    this.requestSave();
    return null;
  }

  duplicatePluginPage(
    view: string,
    epoch: number,
    id: string,
  ): ReturnType<DocumentPorts["duplicatePage"]> {
    const surface = this.surface;
    const index = this.pluginPageIndex(view, epoch, id);
    if (!surface || index < 0)
      return { code: "InvalidInput", message: "The page no longer exists." };
    if (this.guard.locked) return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (isReadOnly(surface.document))
      return {
        code: "ReadOnly",
        message:
          "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      };
    if (surface.document.single === true || this.isPractice)
      return { code: "Unsupported", message: "This page cannot be duplicated." };
    const copy = duplicatePageAfter(surface.document, index);
    if (!copy) return { code: "InvalidInput", message: "The page could not be duplicated." };
    surface.applyCommand(new AddPage(copy.index, copy.page));
    surface.goToPage(copy.index, true);
    this.requestSave();
    return null;
  }

  deletePluginPage(
    view: string,
    epoch: number,
    id: string,
  ): ReturnType<DocumentPorts["deletePage"]> {
    const surface = this.surface;
    const index = this.pluginPageIndex(view, epoch, id);
    if (!surface || index < 0)
      return { code: "InvalidInput", message: "The page no longer exists." };
    if (this.guard.locked) return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (isReadOnly(surface.document))
      return {
        code: "ReadOnly",
        message:
          "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      };
    if (surface.document.pages.length <= 1 || this.isPractice)
      return { code: "Unsupported", message: "This page cannot be deleted." };
    surface.applyCommand(new RemovePage(index));
    surface.goToPage(Math.min(index, surface.document.pages.length - 1));
    new Notice(`Deleted page ${index + 1}. Undo (Cmd/Ctrl+Z) brings it back.`);
    this.requestSave();
    return null;
  }

  assertPluginPageEditable(
    view: string,
    epoch: number,
    id: string,
  ): ReturnType<DocumentPorts["assertPageEditable"]> {
    const surface = this.surface;
    if (!surface || this.pluginPageIndex(view, epoch, id) < 0)
      return { code: "InvalidInput", message: "The page no longer exists." };
    if (this.guard.locked) return { code: "ReadOnly", message: READ_ONLY_NOTICE };
    if (isReadOnly(surface.document))
      return {
        code: "ReadOnly",
        message:
          "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      };
    return null;
  }

  setPluginPageTitle(
    view: string,
    epoch: number,
    id: string,
    title: string | null,
  ): ReturnType<DocumentPorts["setPageTitle"]> {
    const error = this.assertPluginPageEditable(view, epoch, id);
    if (error) return error;
    if (title !== null && normalizePageTitle(title) === undefined)
      return { code: "InvalidInput", message: "The page title cannot be empty." };
    const surface = this.surface;
    const page = surface?.document.pages[this.pluginPageIndex(view, epoch, id)];
    if (!surface || !page) return { code: "InvalidInput", message: "The page no longer exists." };
    if (title === null && page.title === undefined) return null;
    surface.applyCommand(new SetPageTitle(page, title));
    this.requestSave();
    return null;
  }

  setPluginSectionTitle(
    view: string,
    epoch: number,
    pageId: string,
    sectionId: string,
    title: string | null,
  ): ReturnType<DocumentPorts["setSectionTitle"]> {
    const error = this.assertPluginPageEditable(view, epoch, pageId);
    if (error) return error;
    if (title !== null && normalizePageTitle(title) === undefined)
      return { code: "InvalidInput", message: "The section title cannot be empty." };
    const surface = this.surface;
    const page = surface?.document.pages[this.pluginPageIndex(view, epoch, pageId)];
    const section = page?.sections?.find((candidate) => {
      const handle = this.pluginSectionHandles.get(candidate);
      return handle?.view === view && handle.epoch === epoch && handle.id === sectionId;
    });
    if (!surface || !page || !section)
      return { code: "InvalidInput", message: "The section no longer exists." };
    surface.applyCommand(
      new SetSection(page, section.id, title === null ? null : { ...section, title }),
    );
    this.requestSave();
    return null;
  }

  /** A plugin tool's options, in a popover under its toolbar item. */
  openPluginOptions(options: {
    anchor: string;
    invoker?: HTMLElement;
    title: string;
    controls: readonly Control[];
    guard: GuardedCall;
    closed: () => void;
  }): Disposable {
    const toolbar = this.toolbar;
    if (!toolbar) {
      options.closed();
      return { dispose: () => {} };
    }
    const updates = new Set<() => void>();
    const refresh = (): void => {
      for (const update of [...updates]) options.guard(update)();
    };
    const render = (body: HTMLElement, controls: readonly Control[], owner: Component): void => {
      renderControls(body, controls, {
        overlayHost: this.contentEl,
        app: this.app,
        owner,
        guard: options.guard,
        watch: (update) => {
          updates.add(update);
          owner.register(() => updates.delete(update));
        },
        refresh,
        cleanup: (dispose) => owner.register(dispose),
        close: () => toolbar.closePluginPopover(options.anchor, body),
        openSubmenu: (anchor, title, children) => {
          const childOwner = new Component();
          childOwner.load();
          let child: HTMLElement | null = null;
          try {
            child = toolbar.openPluginSubmenu(options.anchor, anchor, title, () =>
              childOwner.unload(),
            );
            if (!child) {
              childOwner.unload();
              return;
            }
            render(child, children, childOwner);
          } catch (error) {
            if (child) toolbar.closePluginPopover(options.anchor, child);
            else childOwner.unload();
            throw error;
          }
        },
      });
    };
    const owner = new Component();
    owner.load();
    owner.register(() => {
      if (this.pluginOptionsUpdates.get(options.anchor) === refresh)
        this.pluginOptionsUpdates.delete(options.anchor);
    });
    let body: HTMLElement | null = null;
    try {
      const closed = (): void => {
        owner.unload();
        options.closed();
      };
      body = options.invoker
        ? toolbar.openPluginSubmenu(options.anchor, options.invoker, options.title, closed)
        : toolbar.openPluginPopover(options.anchor, options.title, closed);
      if (!body) {
        owner.unload();
        options.closed();
        return { dispose: () => {} };
      }
      this.pluginOptionsUpdates.set(options.anchor, refresh);
      render(body, options.controls, owner);
    } catch (error) {
      if (body) toolbar.closePluginPopover(options.anchor, body);
      else owner.unload();
      throw error;
    }
    return { dispose: () => toolbar.closePluginPopover(options.anchor, body) };
  }

  // --- Opening and closing ---------------------------------------------------

  override async onOpen(): Promise<void> {
    this.buildDom();
    this.mounted = true;
    this.pluginView = this.plugin.openPluginView(this);
    this.pluginKnownPages = [...this.doc.pages];
    this.pluginKnownPages.forEach((_, index) =>
      this.pluginPageAt(this.pluginView!, this.pluginDocumentEpoch, index),
    );
    this.publishPluginReload();
    this.sidebar?.refreshPageActions();
    this.toolbar?.syncActive();
    this.mountPluginLayer();
    this.unwatchPluginToolbar = this.plugin.pluginToolbar.subscribe(() =>
      this.toolbar?.refreshPluginItems(),
    );
    this.unwatchPluginPageActions = this.plugin.pluginPageActions.subscribe(() =>
      this.sidebar?.refreshPageActions(),
    );
    this.unwatchPluginPageSelection = this.plugin.pluginPageSelection.subscribe(() =>
      this.sidebar?.refreshSelectionActions(),
    );
    this.unwatchPluginEditingActions = this.plugin.pluginEditingActions.subscribe(() =>
      this.surface?.refreshEditingActions(),
    );
    this.unwatchCompanionPalettes = this.plugin.pluginCompanion.subscribe(() =>
      this.companion?.palettesChanged(),
    );
    // The file loaded before the view opened: put it on its page now.
    if (this.loadedPath !== null) this.applyPendingPage();
    void this.plugin.maybeShowScribbleNotice();
  }

  /**
   * Before the note goes (the tab closes, or opens another file), finish a
   * running recording so it joins *this* note, and save that.
   */
  override async onUnloadFile(file: TFile): Promise<void> {
    if (this.file !== file) return;
    const document = this.doc;
    // The conversation was about this notebook's pages.
    this.chatPanel?.close();
    this.askModal?.close();
    this.askSession?.dispose();
    this.askSession = null;
    const penFinished =
      this.file === file && this.surface?.document === this.doc && this.surface.finishPluginPen();
    this.unloadingDocument = document;
    const audioFinished = await this.audio?.finishForUnload();
    if (this.file !== file || this.doc !== document) return;
    if (penFinished || audioFinished) this.encoder.touchAll();
    await this.save(true);
    if (this.file === file && this.doc === document) {
      await this.preserveUnsaved();
      if (this.file === file && this.doc === document) void this.preserveUnsaved();
    }
  }

  /**
   * Obsidian's save, put off while the pen is writing, and then made in the
   * background (background-save.ts): a stall mid-stroke is ink lost on
   * iPadOS before 18.2 (write-hold.ts). `clear` (the note is closing;
   * Obsidian then clears the view) never waits, and is made on the main
   * thread at once, as it always was. A save put off is made once the pen
   * has been up a moment.
   */
  override async save(clear?: boolean): Promise<void> {
    if (!clear && this.writeHold.holdSave(performance.now())) return;
    await this.saveNow(clear);
  }

  /**
   * Save at once, whatever the pen is doing: in the background, unless the
   * note is closing (`clear`) or `now` says it must be on disk before this
   * returns. A save made now drops any background save still running, whose
   * result would be older.
   */
  private async saveNow(clear?: boolean, now = false): Promise<void> {
    this.writeHold.saved();
    if (clear) {
      const revision = this.fileRevision;
      this.saver.supersede();
      for (let attempt = 0; attempt < CLOSE_SAVE_ATTEMPTS; attempt++) {
        const result = await this.writeFile();
        if (
          result === "failed" ||
          !revision ||
          this.fileRevision !== revision ||
          this.file !== revision.file
        )
          return;
        if (revision.saved === this.contentRevision && !revision.conflict) {
          this.clear();
          return;
        }
      }
      new Notice(
        "FolioWorks: the notebook kept changing during the final save. The latest edits are still unsaved.",
        10000,
      );
      return;
    }
    if (now) {
      this.saver.supersede();
      await this.writeFile();
      return;
    }
    await this.saver.save();
  }

  /** The pen touched the page or left it: hold, or let go of, what would stall it. */
  private penActivity(down: boolean): void {
    this.penIsDown = down;
    if (down) this.companion?.collapse();
    window.clearTimeout(this.quietTimer);
    this.quietTimer = 0;
    const t = performance.now();
    if (down) {
      this.writeHold.penDown(t);
      this.pdfCache?.setHeld(true);
      this.pdfText?.setHeld(true);
      // Should the lift never arrive, let go anyway.
      this.quietTimer = window.setTimeout(() => this.penQuiet(), this.writeHold.quietIn(t));
      return;
    }
    this.writeHold.penUp(t);
    // Waited too long: made now, in the gap between two strokes.
    if (this.writeHold.overdue(t)) void this.saveNow();
    this.quietTimer = window.setTimeout(() => this.penQuiet(), this.writeHold.quietIn(t));
  }

  /** The pen has been up a moment: rasterise what waited, and make the save that did. */
  private penQuiet(): void {
    this.quietTimer = 0;
    this.pdfCache?.setHeld(false);
    this.pdfText?.setHeld(false);
    if (this.writeHold.savePending) void this.saveNow();
  }

  override async onClose(): Promise<void> {
    const file = this.file;
    if (file && this.fileRevision?.file === file) {
      try {
        await this.onUnloadFile(file);
      } catch (error) {
        new Notice(
          `FolioWorks: could not finish saving the notebook (${errorMessage(error)}).`,
          10000,
        );
      }
    }
    await this.preserveUnsaved();
    void this.preserveUnsaved();
    this.fileRevision = null;
    this.writeHold.saved();
    this.surface?.discardStalePen();
    this.askModal?.close();
    this.askSession?.dispose();
    this.askSession = null;
    this.unwatchPluginToolbar?.();
    this.unwatchPluginToolbar = null;
    this.unwatchPluginPageActions?.();
    this.unwatchPluginPageActions = null;
    this.unwatchPluginPageSelection?.dispose();
    this.unwatchPluginPageSelection = null;
    this.unwatchPluginEditingActions?.dispose();
    this.unwatchPluginEditingActions = null;
    this.unwatchCompanionPalettes?.();
    this.unwatchCompanionPalettes = null;
    this.pluginLayer?.destroy();
    this.pluginLayer = null;
    this.unwatchPluginDecorations?.();
    this.unwatchPluginDecorations = null;
    if (this.pluginView !== null) this.plugin.closePluginView(this.pluginView);
    this.pluginView = null;
    this.recordLastPage();
    this.audio?.destroy();
    this.audio = null;
    window.clearTimeout(this.calculationTimer);
    this.calculationTimer = 0;
    this.pendingCalculation = null;
    this.wordPopover?.close();
    this.wordPopover = null;
    window.clearTimeout(this.quietTimer);
    this.quietTimer = 0;
    this.saver.stop();
    this.writingControls?.destroy();
    this.writingControls = null;
    this.surface?.destroy();
    this.surface = null;
    this.toolbar?.destroy();
    this.toolbar = null;
    this.companion?.destroy();
    this.companion = null;
    this.unwatchUpdates?.();
    this.unwatchUpdates = null;
    this.sidebar?.destroy();
    this.chatPanel?.destroy();
    this.chatPanel = null;
    this.sidebar = null;
    this.shortcuts?.close();
    this.shortcuts = null;
    this.graphWindow?.close();
    this.graphWindow = null;
    if (this.transcription) this.transcription.cancelled = true;
    this.pdfCache?.destroy();
    this.pdfCache = null;
    this.pdfText?.destroy();
    this.pdfText = null;
    if (this.pdfWorkerHeld) {
      this.pdfWorkerHeld = false;
      releasePdfWorker();
    }
    this.backdrops = null;
    this.thumbBackdrops = null;
    this.images?.destroy();
    this.images = null;
    this.textPanel = null;
    this.contentEl.empty();
    this.mounted = false;
  }

  override onResize(): void {
    this.relayout();
  }

  /**
   * Lay the pages out again for the view's size, and put the options pill
   * back inside the page area: it is placed as a fraction of that area, so
   * a resize, an iPad rotation or a theme's different metrics could leave
   * it off-screen.
   */
  private relayout(): void {
    this.surface?.layout();
    this.syncSidebarInset();
  }

  /** Fit the page to the view and go back to the top (the "fit" command). */
  resetView(): void {
    this.surface?.resetView();
  }

  zoomIn(): void {
    this.surface?.zoomIn();
  }

  zoomOut(): void {
    this.surface?.zoomOut();
  }

  /** Show or hide the input debug overlay (the command, and the setting). */
  setDebug(enabled: boolean): void {
    this.showHud = enabled;
    this.surface?.setDebug(enabled);
  }

  /**
   * The cursor over the page for the pens: the ink dot (FineNotes#27), the
   * small crosshair (FineNotes#25) or the arrow. Only on a computer: a
   * finger or the Pencil has no cursor to replace.
   */
  setPenCursor(style: unknown): void {
    this.surface?.setPenCursor(Platform.isMobile ? "arrow" : penCursorStyleOf(style));
  }

  setCompanionActions(actions: unknown): void {
    this.companion?.setActions(companionActionsOf(actions));
  }

  setShowScrollControls(show: boolean): void {
    this.writingControls?.setShowArrows(show);
  }

  /** Settings changed: reorder and hide the mounted toolbar immediately. */
  setToolbarItems(items: unknown): void {
    this.toolbar?.setToolbarItems(toolbarItemsOf(items));
  }

  refreshSavedPens(): void {
    this.toolbar?.refreshSavedPens();
  }

  /** Apply settings-page tool defaults to this open notebook without changing the active pen. */
  refreshToolOptions(): void {
    for (const listener of [...this.calculatorSettingsListeners]) listener();
    const next = toolStateFrom(this.settings);
    Object.assign(this.toolState, {
      shapeSnapEnabled: next.shapeSnapEnabled,
      eraserMode: next.eraserMode,
      eraserSize: next.eraserSize,
      eraserFilter: next.eraserFilter,
      lassoMode: next.lassoMode,
      lassoFilter: next.lassoFilter,
      textStyle: next.textStyle,
      textPinned: next.textPinned,
      textDragSize: next.textDragSize,
      penAutoShape: next.penAutoShape,
      penGestures: next.penGestures,
      shapeColor: next.shapeColor,
      shapeStyle: next.shapeStyle,
    });
    this.toolbar?.setState(this.toolState);
    const ruler = parseRulerSettings(this.settings.ruler);
    this.surface?.setRulerSettings(ruler);
  }

  /** Toggle the radial Pencil menu at the latest tip position. */
  private customizeMenuWasVisible = false;
  private customizePreviewActive = false;

  togglePencilMenu(): boolean {
    const open = this.companion?.toggleAt(this.pencilTip) ?? false;
    this.toolbar?.setPenMenuActive(open);
    return open;
  }

  private runCompanionAction(action: CompanionAction): void {
    if (action === "distraction-free") {
      this.writingControls?.setDistractionFree(!this.writingControls.distractionFree);
      return;
    }
    if (action === "prevent-scrolling") {
      this.writingControls?.setScrollLocked(!this.writingControls.scrollLocked);
      return;
    }
    if (action === "stickers" || action === "sticky" || action === "color") return;
    if (action === "ruler") {
      const binding = this.rulerPointer;
      if (binding?.current()) binding.handler.toggle();
      return;
    }
    if (this.isProtected()) return;
    if (!this.isToolAvailable(action)) return;
    if (action === "highlighter") this.toolState.penType = "highlighter";
    else if (action === "pen" && this.toolState.penType === "highlighter") {
      this.toolState.penType = "fountain";
    }

    this.toolState.tool = action;
    this.surface?.setTool(action);
    this.toolbar?.setState(this.toolState);
  }

  private isToolAvailable(tool: ActiveTool): boolean {
    const pluginId = RESERVED_TOOLBAR_ALIASES[tool === "highlighter" ? "pen" : tool];
    return !pluginId || this.plugin.pluginToolbar.has(pluginId);
  }

  /** Keep the pen in hand for the next notebook, and the next start (FineNotes#24). */
  private rememberPen(): void {
    const tool = this.toolState.tool;
    if ((tool !== "pen" && tool !== "highlighter") || this.toolbar?.isFavoritePenSelected()) return;
    this.plugin.saveLastPen(penOfState(this.toolState));
  }

  /** The pressure setting changed: the pen in hand widens with pressure if it is a pressure pen. */
  setPressureWidth(enabled: boolean): void {
    this.surface?.setPressure(enabled && penTypeFor(this.toolState).pressure);
    this.surface?.setInkPressure(enabled);
    this.updateSidebarRendering();
  }

  /** The paper theme the pages are shown in (`shownPaperTheme`). */
  private shownPaper(): PaperTheme {
    return shownPaperTheme(this.settings, this.containerEl.doc.body.hasClass("theme-dark"));
  }

  /** The dark pages settings or Obsidian's theme changed: show the pages as they now say. */
  syncPaperTheme(): void {
    const surface = this.surface;
    if (!surface) return;
    const theme = this.shownPaper();
    this.contentEl.toggleClass("theme-dark", theme.night === true);
    this.contentEl.toggleClass("theme-light", theme.night !== true);
    this.toolbar?.refreshExpansionTheme();
    if (surface.paperTheme === theme) return;
    surface.setPaperTheme(theme);
    this.updateSidebarRendering();
  }

  /** The recent strokes and the recogniser's verdicts on them, as JSON, for bug reports. */
  exportDiagnostics(): string | null {
    return (
      this.surface?.exportDiagnostics({
        version: this.plugin.manifest.version,
        file: this.file?.path ?? null,
        // A lag after a cold start, pinned without a console (startup-log.ts).
        startup: this.plugin.startup.report(),
      }) ?? null
    );
  }

  /** Prepare scoped page operations; the cloud AI plugin sequences the job. */
  prepareTranscription(
    provider: RecognitionProvider,
    auto = false,
    current: () => boolean = () => true,
  ): TranscriptionJob | null {
    if (!current()) return null;
    if (this.guard.locked) {
      if (!auto) new Notice(READ_ONLY_NOTICE);
      return null;
    }
    if (this.transcription) {
      if (!auto) new Notice("FolioWorks: a transcription is already running.");
      return null;
    }
    if (provider.id === MANUAL_PROVIDER_ID) {
      if (!auto) {
        if (!this.textPanelOpen) this.toggleTextPanel();
        new Notice("FolioWorks: manual transcription — type it in the text-layer panel.");
      }
      return null;
    }
    const doc = this.doc;
    const currentPage = doc.pages[this.surface?.currentPage ?? 0];
    const pages = auto ? (currentPage ? [currentPage] : []) : [...doc.pages];
    const keys = pageKeys(doc.pages);
    const recorded = transcriptHashes(readTextSection(this.noteBody));
    const pageKeysAtStart = pages.map((page) => keys[doc.pages.indexOf(page)]);
    const run = { cancelled: false };
    let progress: Notice | null = null;
    return {
      get current() {
        return current();
      },
      get cancelled() {
        return run.cancelled;
      },
      pages: pages.map((page, index) => ({
        empty: !hasTranscribableContent(page),
        recorded: recorded.has(pageKeysAtStart[index]),
        unchanged:
          provider.requiresNetwork &&
          recorded.get(pageKeysAtStart[index]) === pageContentHash(page),
      })),
      clear: (indexes) => {
        if (current() && !this.transcription)
          this.writeTranscripts(
            indexes.map((index) => ({ key: pageKeysAtStart[index], text: "", hash: "" })),
          );
      },
      empty: (cleared, unchanged) => {
        if (!auto && current())
          new Notice(
            cleared > 0
              ? `FolioWorks: cleared the transcription of ${cleared === 1 ? "a page that no longer has any writing" : `${cleared} pages that no longer have any writing`}.`
              : unchanged > 0
                ? "FolioWorks: the transcription is already up to date."
                : "FolioWorks: nothing to transcribe yet.",
          );
      },
      begin: () => {
        if (!current()) return false;
        if (this.transcription) {
          if (!auto) new Notice("FolioWorks: a transcription is already running.");
          return false;
        }
        this.transcription = run;
        progress = auto ? null : new Notice("FolioWorks: transcribing…", 0);
        progress?.messageEl.addEventListener("click", () => {
          run.cancelled = true;
        });
        return true;
      },
      pageNumber: (index) => {
        const position = this.doc.pages.indexOf(pages[index]);
        return position < 0 ? null : position + 1;
      },
      progress: (page, done, total) => {
        const count = total > 1 ? ` (${done + 1} of ${total})` : "";
        progress?.setMessage(`FolioWorks: transcribing page ${page}${count}… Tap to stop.`);
      },
      read: async (index) => {
        const page = pages[index];
        if (!page || !current()) return false;
        const hash = pageContentHash(page);
        const image = provider.requiresNetwork ? await this.renderForAi(page) : null;
        if (!current()) return false;
        const result = await provider.recognize({
          strokes: page.strokes,
          pageImage: image ?? undefined,
          onProgress: (message) => progress?.setMessage(`FolioWorks: ${message}`),
        });
        if (!this.mounted || !current()) return false;
        this.writeTranscripts([{ page, text: result.text, hash }]);
        return true;
      },
      finish: () => {
        progress?.hide();
        if (this.transcription === run) this.transcription = null;
      },
      failure: (page, error, done) => {
        if (current())
          new Notice(
            `FolioWorks: transcription failed on page ${page}: ${errorMessage(error)}` +
              (done > 0 ? ` (the ${done} page${done === 1 ? "" : "s"} before it were saved)` : ""),
            10000,
          );
      },
      success: (done, total, unchanged) => {
        if (auto || !current()) return;
        if (done > 0 && !this.textPanelOpen) this.toggleTextPanel();
        const skipped =
          unchanged > 0 ? ` ${unchanged} unchanged page${unchanged === 1 ? "" : "s"} skipped.` : "";
        new Notice(
          run.cancelled && done < total
            ? `FolioWorks: stopped — transcribed ${done} of ${total} pages.${skipped}`
            : `FolioWorks: transcribed ${done === 1 ? "the page" : `${done} pages`} into the text layer — review and edit it.${skipped}`,
        );
      },
    };
  }

  /**
   * Merge page transcriptions into the managed section, in page order. Accepts
   * either a page (resolved to its key now, as pages may have moved during a
   * long run) or a ready key.
   */
  private writeTranscripts(
    updates: ReadonlyArray<
      TranscriptUpdate | { page: Page; text: string; hash: string; device?: boolean }
    >,
  ): void {
    const keys = pageKeys(this.doc.pages);
    const resolved: TranscriptUpdate[] = [];
    for (const update of updates) {
      if (!("page" in update)) {
        resolved.push(update);
        continue;
      }
      const index = this.doc.pages.indexOf(update.page);
      if (index >= 0) {
        const { text, hash, device } = update;
        resolved.push({ key: keys[index], text, hash, ...(device ? { device } : {}) });
      }
    }
    const section = updatePageTranscripts(readTextSection(this.noteBody), keys, resolved);
    this.noteBody = writeTextSection(this.noteBody, section);
    this.textPanel?.load(this.noteBody);
    this.requestBodySave();
  }

  /** The page as the reader sees it, sized for a vision model. */
  private async renderForAi(page: Page): Promise<RenderedPage | null> {
    if (!this.backdrops) return null;
    return renderPageForAi(page, this.backdrops, {
      usePressure: this.settings.pressureWidth,
      highlighterAlpha: this.settings.highlighterAlpha,
      // Pictures the page shows are part of what the model should see. One
      // not decoded yet (rare: the page being read is on screen) draws as
      // the missing-image box rather than holding the request up.
      ...(this.images ? { images: this.images } : {}),
    });
  }

  // --- AI menu --------------------------------------------------------------

  readPluginAssistance(): AssistanceSnapshot | null {
    if (!this.surface) return null;
    const doc = this.doc;
    const items = buildAiMenu({
      setup: this.plugin.aiSetup(),
      notebookAskable: doc.pages.some(hasAskableContent),
      multiPage: doc.pages.length > 1,
      recordings: doc.recordings?.length ?? 0,
      device: this.deviceReading(),
      transcribing: this.plugin.speech.running?.percent,
    });
    return { items, keyFolded: aiKeyFolded(this.plugin.aiSetup()) };
  }

  registerAudioCloudTranscriber(
    current: () => boolean,
    run: (job: AudioCloudJob) => Promise<void>,
  ): Disposable {
    return this.audio?.registerCloudTranscriber(current, run) ?? { dispose() {} };
  }

  registerAudioDeviceTranscriber(
    current: () => boolean,
    run: (job: AudioDeviceJob) => Promise<void>,
  ): Disposable {
    return this.audio?.registerDeviceTranscriber(current, run) ?? { dispose() {} };
  }

  audioTranscriptionMenu(
    current: () => boolean,
    resources: Resources,
    device: boolean,
  ): AudioTranscriptionMenu | null {
    return this.audio?.transcriptionMenu(current, resources, device) ?? null;
  }

  registerAudioReplay(current: () => boolean, replay: AudioReplayHandler): Disposable {
    return this.audio?.registerReplay(current, replay) ?? { dispose() {} };
  }

  registerAudioPlayback(current: () => boolean, playback: AudioPlaybackHandler): Disposable {
    return this.audio?.registerPlayback(current, playback) ?? { dispose() {} };
  }

  registerAudioRecording(current: () => boolean, recording: AudioRecordingHandler): Disposable {
    return this.audio?.registerRecording(current, recording) ?? { dispose() {} };
  }

  runPluginAssistance(id: string): void {
    const action = this.aiActions()[id];
    if (!action) throw new Error("Unknown assistance action");
    action();
  }

  async togglePluginAssistance(id: string, on: boolean): Promise<void> {
    if (id !== "check-words") throw new Error("Unknown assistance switch");
    await this.plugin.setWordChecking(on);
  }

  /** Insert a palette glyph at its drop point, preferring the writer's practice sample. */
  async insertMathSymbol(symbol: string, at: { x: number; y: number } | null): Promise<void> {
    const surface = this.surface;
    if (!surface || this.isProtected()) return;
    const dropped = at ? surface.pagePointAtClient(at.x, at.y) : null;
    if (at && !dropped) return;
    const index = dropped?.pageIndex ?? surface.currentPage;
    const page = surface.document.pages[index];
    if (!page) return;
    const visible = surface.visiblePageRect(index) ?? {
      x: 0,
      y: 0,
      w: page.geometry.width,
      h: page.geometry.height,
    };
    const centre = dropped ?? {
      pageIndex: index,
      x: visible.x + visible.w / 2,
      y: visible.y + visible.h / 2,
    };
    const sample = await readPracticeGlyph(this.plugin.learningHost(), symbol);
    if (this.surface !== surface || this.isProtected()) return;
    const preview = sample
      ? inkFromSample(sample.strokes, { x: 0, y: 0 }, this.toolState.color)
      : inkMath(symbol, { x: 0, y: 0 }, this.toolState.color, 2.2, 1.55);
    if (!preview || preview.strokes.length === 0) return;
    const origin = { x: centre.x - preview.width / 2, y: centre.y - preview.height / 2 };
    const ink = sample
      ? inkFromSample(sample.strokes, origin, this.toolState.color)
      : inkMath(symbol, origin, this.toolState.color, 2.2, 1.55);
    if (ink) surface.insertGeneratedInk(page.id, ink.strokes);
  }

  /**
   * Run `listener` when the calculator settings change on the settings tab
   * (the calculator plugin re-reads them); returns the undo.
   */
  watchCalculatorSettings(listener: () => void): () => void {
    this.calculatorSettingsListeners.add(listener);
    return () => this.calculatorSettingsListeners.delete(listener);
  }

  /** A plugin's floating window (`ui.floatingWindow`) over this notebook. */
  openPluginWindow(request: FloatingWindowRequest): HostFloatingWindow {
    return openPluginFloatingWindow(this.contentEl, request, (item, active) => {
      const id = this.plugin.pluginToolbar.get(item)?.legacyToolbarId ?? item;
      this.toolbar?.setActionActive(id as ToolbarItemId, active);
    });
  }

  /** The notebook's own graph, for the calculator plugin's graph pane. */
  calculatorNotebookGraph(): HostCalculatorGraph {
    return calculatorGraph(graphStateFor(this.file?.path ?? ""), {
      kind: "notebook",
      angle: null,
      commit: (spec) => this.insertGraph(spec),
      popOut: () => this.openGraphWindow(),
    });
  }

  /**
   * The calculator's graph, popped out to float over the notebook
   * (`graph-window.ts`); raised again when it is already open.
   */
  private openGraphWindow(): void {
    if (this.graphWindow?.isOpen) {
      this.graphWindow.raise();
      return;
    }
    const path = this.file?.path ?? "";
    const data = (): ReturnType<typeof parseCalculatorData> =>
      parseCalculatorData(this.settings.calculator);
    this.graphWindow = new GraphWindow({
      container: this.contentEl,
      state: graphStateFor(path),
      angle: () => data().prefs.angle,
      editLine: (id) => this.calculatorOnLine(id),
      insertGraph: (spec) => this.insertGraph(spec),
      drawMath: drawGraphMath,
      place: () => windowOf(data(), path),
      savePlace: (place) => this.plugin.saveCalculator(withWindow(data(), path, place)),
      closed: () => {
        this.graphWindow = null;
      },
    });
  }

  /** The calculator on its keys, typing a line of the graph (from the graph window). */
  private calculatorOnLine(id: string | null): void {
    const view = this.pluginView;
    if (view === null || !this.plugin.calculatorEditors.editLine(view, id)) {
      new Notice(CALCULATOR_OFF);
    }
  }

  /**
   * Edit graph on a selected graph: the calculator plugin opens on its graph
   * pane with this graph's expressions, view and angle; its Update graph
   * commits the edit as one undo step.
   */
  private editGraph(pageId: string, graph: GraphElement, resources?: Resources): void {
    const surface = this.surface;
    const page = surface?.document.pages.find(
      (item) => item.id === pageId && item.graphs?.includes(graph),
    );
    if (!surface || !page || this.isProtected()) return;
    const revision = this.pluginRevision;
    const spec = specOfGraph(graph);
    const edited = calculatorGraph(newGraphState(spec), {
      kind: "page",
      angle: spec.angle ?? "rad",
      commit: (next) =>
        !resources?.signal.aborted &&
        this.surface === surface &&
        this.pluginRevision === revision &&
        surface.document.pages.includes(page) &&
        !!page.graphs?.includes(graph) &&
        this.applyGraphEdit(pageId, graph, next),
    });
    const view = this.pluginView;
    if (view === null || !this.plugin.calculatorEditors.editGraph(view, edited)) {
      new Notice(CALCULATOR_OFF);
    }
  }

  /**
   * A calculation as a text box in the middle of what is in view of the
   * current page, in the Text tool's style, sized to its text: one undo step.
   */
  insertCalculatorScreen(expression: string | null, answer: string, base: NumberBase): boolean {
    const surface = this.surface;
    if (!surface || this.isProtected()) return false;
    const index = surface.currentPage;
    const page = surface.document.pages[index];
    if (!page) return false;
    const configuredHeight = this.settings.calculatorInkHeight;
    const height =
      typeof configuredHeight === "number" && Number.isFinite(configuredHeight)
        ? Math.min(16, Math.max(4, configuredHeight))
        : 8;
    const ink = calculatorInk(expression, answer, base, this.toolState.color, height);
    if (!ink) {
      new Notice("This calculation contains symbols that cannot yet be inserted as ink.");
      return false;
    }
    const at = centredOrigin(surface.visiblePageRect(index), page.geometry, ink.width, ink.height);
    const drafts = ink.strokes.map((stroke) => ({
      ...stroke,
      pts: stroke.pts.map((value, i) => value + (i % 3 === 0 ? at.x : i % 3 === 1 ? at.y : 0)),
    }));
    return surface.insertGeneratedInk(page.id, drafts);
  }

  insertCalculation(text: string): boolean {
    const surface = this.surface;
    if (!surface || this.isProtected()) return false;
    const index = surface.currentPage;
    const page = surface.document.pages[index];
    if (!page) return false;
    if (canInkMath(text)) {
      const preview = inkMath(text, { x: 0, y: 0 }, this.toolState.color);
      const at = centredOrigin(
        surface.visiblePageRect(index),
        page.geometry,
        preview.width,
        preview.height,
      );
      return surface.insertGeneratedInk(page.id, inkMath(text, at, this.toolState.color).strokes);
    }
    const style = textStyleOf(sanitizeTextStyle(this.settings.textStyle));
    // A first guess at the box's size, to centre it; the box fits its text.
    // Steps come as several lines: the widest one sets the width.
    const longest = Math.max(...text.split("\n").map((line) => line.length));
    const w = Math.max(80, longest * style.fontSize * 0.55);
    const at = centredOrigin(
      surface.visiblePageRect(index),
      page.geometry,
      w,
      style.fontSize * 1.4,
    );
    surface.applyCommand(
      new AddTextBoxToPage(page.id, {
        id: nextElementId(surface.document, "t"),
        x: at.x,
        y: at.y,
        w: 80,
        fit: true,
        text,
        ...style,
      }),
    );
    this.requestSave();
    return true;
  }

  /**
   * A graph from the calculator, in the middle of what is in view of the
   * current page, selected so its bar (Explore, Edit) is right there: one
   * undo step.
   */
  insertGraph(spec: GraphSpec): boolean {
    const surface = this.surface;
    if (!surface || this.isProtected()) return false;
    const index = surface.currentPage;
    const page = surface.document.pages[index];
    if (!page) return false;
    // The frame takes the view's shape, as the pop-up showed it, within bounds.
    const h = graphFrameHeight(spec, GRAPH_DEFAULT_W, GRAPH_DEFAULT_H);
    const at = centredOrigin(surface.visiblePageRect(index), page.geometry, GRAPH_DEFAULT_W, h);
    const graph = graphFromSpec(nextGraphId(surface.document), at.x, at.y, spec);
    if (graph.spec.expressions.length === 0) return false;
    graph.h = h;
    surface.applyCommand(new AddGraph(page.id, graph));
    surface.selectGraph(page.id, graph.id);
    this.requestSave();
    return true;
  }

  /** What Edit graph gave back for `graph`: its whole new spec, one undo step. */
  applyGraphEdit(pageId: string, graph: GraphElement, spec: GraphSpec): boolean {
    const surface = this.surface;
    if (!surface || this.isProtected()) return false;
    const page = surface.document.pages.find(
      (item) => item.id === pageId && item.graphs?.includes(graph),
    );
    if (!page) return false;
    // Each curve keeps its colour by position; a new one takes the palette's next.
    const edited = graphFromSpec(graph.id, graph.x, graph.y, spec, graph.colors);
    if (edited.spec.expressions.length === 0) return false;
    surface.applyCommand(new EditGraph(page, graph, { spec: edited.spec, colors: edited.colors }));
    this.requestSave();
    return true;
  }

  /** The on-device reader's state for the AI menu; undefined when it is off. */
  private deviceReading(): DeviceReading | undefined {
    if (this.settings.handwritingOnDevice === false) return undefined;
    const progress = this.plugin.learner.progress;
    return {
      learned: learnedRecord(this.settings, this.plugin.grape.id) !== undefined,
      practiceFiles: practiceFiles(this.plugin.learningHost()).length,
      learning: progress ? (100 * progress.step) / progress.steps : null,
      checkingWords: this.settings.checkHandwrittenWords === true,
    };
  }

  /**
   * What each AI menu entry does, by the id `buildAiMenu` gave it. A new
   * entry (e.g. "transcribe-recording") is one item there and one line here.
   */
  private aiActions(): Record<string, () => void> {
    return {
      learn: () => {
        this.plugin.runPluginCommand("handwriting/learn", this.pluginView);
      },
      practice: () => {
        this.plugin.runPluginCommand("handwriting/practice", this.pluginView);
      },
      "device-settings": () => this.plugin.openSettingsTab(),
      "transcribe-recording": () => {
        this.plugin.runPluginCommand("audio/transcribe-cloud", this.pluginView);
      },
      "transcribe-device": () => {
        this.plugin.runPluginCommand("audio/transcribe-device", this.pluginView);
      },
      "transcribe-device-cancel": () => this.audio?.cancelDeviceTranscription(),
      ask: () => this.openAsk(),
      "generate-image": () => this.openGenerateImage(),
      settings: () => this.plugin.openSettingsTab(),
    };
  }

  // --- Ask AI ---------------------------------------------------------------

  /** What page previews are painted from (the export dialog's, Ask AI's page picker). */
  private previewSources(): PdfExportSources {
    return {
      readPdf: async (path: string) => {
        const file = this.app.vault.getFileByPath(path);
        if (!file) throw new Error(`Missing PDF source — ${path}`);
        return this.app.vault.readBinary(file);
      },
      pdf: this.pdfCache,
      images: this.images,
      paper: paperTheme(false),
      usePressure: this.settings.pressureWidth,
      highlighterAlpha: this.settings.highlighterAlpha,
      furniture: (page) =>
        furnitureText(this.doc, this.doc.pages.indexOf(page), this.notebookTitle()),
      decorations: (page, target) =>
        this.pageDecorations(page, this.doc.pages.indexOf(page), target),
    };
  }

  /** Checked SDK decorations for a page, with no notebook content changed. */
  private pageDecorations(page: Page, index: number, target: RenderTarget): PageDecorationLists {
    const view = this.pluginView;
    const empty: PageDecorationLists = { paperFurniture: [], aboveContent: [] };
    if (view === null || index < 0) return empty;
    const info = {
      index,
      count: this.doc.pages.length,
      widthMm: pageToMm(page.geometry.width),
      heightMm: pageToMm(page.geometry.height),
    };
    const layers = this.plugin.pluginLayers;
    return {
      paperFurniture: layers.pagePrimitives(view, info, target, "paper-furniture"),
      aboveContent: layers.pagePrimitives(view, info, target, "above-content"),
    };
  }

  /** The notebook's name, as a header's `{title}`. */
  private notebookTitle(): string {
    return this.file ? stripInkSuffix(this.file.basename) : "";
  }

  /** Ask, in the layout last chosen: a window, or the sidebar beside the page. */
  private openAsk(): void {
    if (this.isDamaged() || !this.askFactory) return;
    if (this.settings.askLayout === "sidebar" && this.chatPanel) {
      this.setChatPanel(true);
      return;
    }
    const modal = new AskAiModal(
      this.app,
      this.askHost(),
      () => {
        this.setAskLayout("sidebar");
        this.setChatPanel(true);
      },
      () => {
        if (this.askModal === modal) this.askModal = null;
      },
    );
    this.askModal = modal;
    modal.open();
  }

  registerAskConversation(current: () => boolean, factory: AskConversationFactory): Disposable {
    const guarded: AskConversationFactory = (deps, options) => {
      if (!current()) throw new Error("The notebook view has changed.");
      return factory(deps, options);
    };
    this.askFactory = guarded;
    return {
      dispose: () => {
        if (this.askFactory !== guarded) return;
        this.askFactory = null;
        this.askModal?.close();
        this.chatPanel?.close();
        this.askSession?.dispose();
        this.askSession = null;
        this.askChats.clear();
        this.askFiles.clear();
      },
    };
  }

  private setAskLayout(layout: "window" | "sidebar"): void {
    if (this.settings.askLayout === layout) return;
    this.settings.askLayout = layout;
    void this.plugin.saveSettings();
  }

  /**
   * Open or close the Ask sidebar. It takes the left of the page, as the page
   * sidebar does, so opening it closes that one; the page glides aside as
   * it does for the page sidebar.
   */
  private setChatPanel(open: boolean): void {
    const panel = this.chatPanel;
    if (!panel || panel.isOpen === open) return;
    const before = this.surface?.pageClientRect() ?? null;
    if (open) {
      if (this.sidebar?.isOpen) this.sidebar.setOpen(false);
      panel.open();
    } else {
      panel.close();
    }
    this.syncSidebarInset();
    this.surface?.layout();
    if (before) this.surface?.glideFrom(before, PANEL_SLIDE_MS);
  }

  /** What the chat needs from this notebook, in either layout. */
  private askHost(): AskAiHost {
    const session = this.askConversation();
    const doc = this.doc;
    const file = this.file;
    const current = (): boolean =>
      this.doc === doc && this.file === file && this.askSession === session;
    return {
      session,
      sourcePath: this.file?.path ?? "",
      target: targetLabel(this.plugin.textAiConfig()),
      currentPage: () => (current() ? (this.surface?.currentPage ?? 0) + 1 : 1),
      pageHasContent: (n) => {
        if (!current()) return false;
        const page = this.doc.pages[n - 1];
        return !!page && hasAskableContent(page);
      },
      paintThumbnail: async (canvas, n, cssWidth) => {
        if (!current()) return;
        const page = this.doc.pages[n - 1];
        if (page) {
          await paintPagePreview(
            canvas,
            page,
            this.previewSources(),
            cssWidth,
            window.devicePixelRatio || 1,
          );
        }
      },
      insert: (text) => current() && this.insertAnswer(text),
      insertDrawing: async (svg) => {
        const bytes = new TextEncoder().encode(svg);
        const placed = await this.insertImageBytes(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          "image/svg+xml",
          "Drawing.svg",
          {},
          current,
        );
        return placed !== null;
      },
      notebookPdfs: () =>
        current()
          ? pdfsBehind(
              this.doc.pages.map((page) => page.backdrop),
              this.doc.pages.map((_, i) => i + 1),
            )
          : [],
      savedChats: () =>
        current() && this.file
          ? listChats(this.app, this.file.path, this.chatsFolder())
          : Promise.resolve([]),
      openSaved: async (path) => {
        const saved = await readChat(this.app, path);
        if (!current()) return;
        if (!saved) {
          new Notice("FolioWorks: that chat could not be read.");
          return;
        }
        const { chat, revision } = saved;
        this.askChats.set(path, revision);
        for (const turn of chat.turns)
          for (const attachment of turn.files ?? [])
            if (attachment.path) this.askFiles.add(attachment.path);
        session.load(chat, path);
      },
      rememberSave: (save) => {
        if (!current()) return;
        this.settings.askSaveChats = save;
        void this.plugin.saveSettings();
      },
    };
  }

  /**
   * This notebook's conversation, kept while the notebook is open so closing
   * the dialog loses neither the chat nor the draft. Before anything is
   * asked, it follows the page being read.
   */
  private askConversation(): AskConversation {
    const current = (this.surface?.currentPage ?? 0) + 1;
    let session = this.askSession;
    if (!session) {
      const doc = this.doc;
      const file = this.file;
      let authorized = false;
      const factory = this.askFactory;
      if (!factory) throw new Error("Ask AI is unavailable.");
      const live = (): boolean =>
        this.doc === doc &&
        this.file === file &&
        this.askSession === session &&
        this.askFactory === factory;
      session = factory(
        {
          notebookPath: () => file?.path ?? "",
          confirm: async () => {
            authorized = false;
            if (!live()) return false;
            authorized = await this.plugin.confirmAiSend(
              this.plugin.textAiConfig(),
              "Asking about your notes",
              "images of the pages you pick, together with your question,",
            );
            return authorized && live();
          },
          preparePages: async (numbers) => {
            if (!live()) throw new Error("The notebook view has changed.");
            if (!Array.isArray(numbers) || numbers.length > ASK_MAX_PAGES)
              throw new Error("Invalid Ask page selection.");
            const pages = await this.collectAskPages(
              numbers
                .map((n) => n - 1)
                .filter((i) => Number.isInteger(i) && i >= 0 && i < doc.pages.length),
            );
            if (!live()) throw new Error("The notebook view has changed.");
            return pages;
          },
          startAsk: (turns, onStatus) => {
            if (!live() || !authorized) throw new Error("Ask AI is not authorized.");
            authorized = false;
            return this.askWithTools(turns, onStatus, live);
          },
          save: async (chat, path) => {
            const previous = path === null ? null : this.askChats.get(path);
            if (!live() || previous === undefined) throw new Error("The chat is unavailable.");
            const { revision, conflicted } = await writeChat(
              this.app,
              { ...chat, notebook: file?.path ?? "" },
              previous,
              this.chatsFolder(),
              live,
            );
            if (live()) {
              if (path && path !== revision.path) this.askChats.delete(path);
              this.askChats.set(revision.path, revision);
              if (conflicted)
                new Notice(
                  `FolioWorks: the saved chat changed. Your conversation was saved to ${revision.path}.`,
                );
            }
            return revision.path;
          },
          unsave: async (path) => {
            const revision = this.askChats.get(path);
            if (!live() || !revision) throw new Error("The chat is unavailable.");
            await trashChat(this.app, revision, live);
            if (live()) this.askChats.delete(path);
          },
          readFile: (path) =>
            live() && this.askFiles.has(path)
              ? readAttachment(this.app, path)
              : Promise.resolve(null),
          now: () => new Date(),
        },
        { page: current, totalPages: this.doc.pages.length, save: this.settings.askSaveChats },
      );
      this.askSession = session;
    } else {
      session.setTotalPages(this.doc.pages.length);
      if (session.empty) session.newChat(current);
    }
    return session;
  }

  /**
   * Ask's answer: the AI may use the notebook's tools on the way
   * (`askAiWithTools`), whichever vendor answers; a self-hosted endpoint
   * that cannot do tools answers from what was sent.
   */
  private askWithTools(
    turns: readonly ChatTurn[],
    onStatus: (status: string) => void,
    current: () => boolean,
  ): AskToolJob {
    const config = this.plugin.textAiConfig();
    const system = buildAskSystemPrompt();
    return createAskToolJob(config, `${system}\n${buildAskToolsPrompt()}`, turns, {
      totalPages: () => this.doc.pages.length,
      run: (call) => this.runAskTool(call, current),
      onStatus,
      current,
      fallbackSystem: system,
    });
  }

  /** Run one of the AI's notebook tools (`ask-tools.ts`). */
  private async runAskTool(call: AskToolCall, current: () => boolean): Promise<AskToolOutcome> {
    if (!current()) return { text: "The notebook has changed.", isError: true };
    const surface = this.surface;
    const editRefused = (): AskToolOutcome | null =>
      !surface || this.isProtected()
        ? { text: "The notebook cannot be changed right now.", isError: true }
        : null;
    switch (call.tool) {
      case "read_pages": {
        const pages = await this.collectAskPages(call.pages.map((n) => n - 1));
        if (pages.images.length === 0) return { text: "Those pages are empty." };
        const which = pages.pageNumbers.join(", ");
        return {
          text: `Page${pages.pageNumbers.length === 1 ? "" : "s"} ${which} of ${pages.totalPages}, in that order.`,
          images: pages.images,
        };
      }
      case "search_notebook": {
        const hits = searchPages(await this.notebookTextIndex(), call.query);
        return {
          text: searchResultText(
            call.query,
            hits.map((hit) => ({
              page: hit.pageIndex + 1,
              snippets: hit.snippets.map((s) => `${s.before}${s.match}${s.after}`),
            })),
          ),
        };
      }
      case "add_text_box": {
        const refused = editRefused();
        if (refused || !surface) return refused ?? { text: "", isError: true };
        const index = call.page - 1;
        const page = surface.document.pages[index];
        if (!page) return { text: `There is no page ${call.page}.`, isError: true };
        const frame = textBoxFrame(page.geometry, null);
        surface.applyCommand(
          new AddTextBoxToPage(page.id, {
            id: nextElementId(surface.document, "t"),
            x: frame.x,
            y: frame.y,
            w: frame.w,
            text: call.text,
            color: "#1a1a1a",
            fontSize: 22,
          }),
        );
        this.requestSave();
        return {
          text: `Added the text box near the top of page ${call.page}.`,
          done: `Added a text box on page ${call.page}`,
        };
      }
      case "add_page": {
        const refused = editRefused();
        if (refused) return refused;
        if (this.isSinglePage) {
          return { text: "This note is a single page; it cannot have more.", isError: true };
        }
        const before = this.doc.pages.length;
        this.addPage(call.after - 1, true);
        if (this.doc.pages.length === before) return { text: "No page was added.", isError: true };
        return {
          text: `Added page ${call.after + 1} after page ${call.after}. Pages after it moved up by one.`,
          done: `Added page ${call.after + 1}`,
        };
      }
      case "go_to_page":
        surface?.goToPage(call.page - 1, true);
        return { text: `Showing page ${call.page}.`, done: `Went to page ${call.page}` };
      case "insert_drawing": {
        const refused = editRefused();
        if (refused) return refused;
        const bytes = new TextEncoder().encode(call.svg);
        const placed = await this.insertImageBytes(
          bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          "image/svg+xml",
          `${call.title}.svg`,
          { pageIndex: call.page - 1, select: false },
          current,
        );
        if (!placed) return { text: "The drawing could not be placed.", isError: true };
        return {
          text: `Placed the drawing on page ${call.page}, saved as ${placed.path}.`,
          done: `Drew on page ${call.page}`,
        };
      }
      default:
        return this.runOrganiseTool(call);
    }
  }

  /**
   * The tools that organise or annotate the notebook (`ask-tools.ts`): page
   * titles, contents, bookmarks, page order, tables, practice pages, marks
   * and comments. Each is one undoable step.
   */
  private runOrganiseTool(call: AskToolCall): AskToolOutcome {
    const surface = this.surface;
    if (!surface || this.isProtected()) {
      return { text: "The notebook cannot be changed right now.", isError: true };
    }
    const doc = surface.document;
    const pageAt = (n: number): Page | null => doc.pages[n - 1] ?? null;
    const apply = (command: Command): void => {
      surface.applyCommand(command);
      this.requestSave();
    };
    switch (call.tool) {
      case "set_page_title": {
        const page = pageAt(call.page);
        if (!page) break;
        apply(new SetPageTitle(page, call.title || null));
        return call.title
          ? {
              text: `Page ${call.page} is now “${call.title}” in the contents.`,
              done: `Titled page ${call.page} “${call.title}”`,
            }
          : {
              text: `Page ${call.page} has no title now.`,
              done: `Removed page ${call.page}'s title`,
            };
      }
      case "add_section": {
        const page = pageAt(call.page);
        if (!page) break;
        const { width, height } = page.geometry;
        apply(
          new SetSection(page, nextSectionId(doc), {
            x: width * 0.08,
            y: call.y * height,
            title: call.title,
          }),
        );
        return {
          text: `Added “${call.title}” to the contents, on page ${call.page}.`,
          done: `Added “${call.title}” to the contents`,
        };
      }
      case "bookmark_page": {
        const page = pageAt(call.page);
        if (!page) break;
        apply(new SetPageBookmark(page, call.bookmarked));
        return call.bookmarked
          ? { text: `Bookmarked page ${call.page}.`, done: `Bookmarked page ${call.page}` }
          : {
              text: `Page ${call.page} has no bookmark now.`,
              done: `Unbookmarked page ${call.page}`,
            };
      }
      case "move_page": {
        if (this.isSinglePage) return { text: "This note is a single page.", isError: true };
        apply(new MovePage(call.page - 1, call.to - 1));
        this.sidebar?.flush();
        return {
          text: `Page ${call.page} is now page ${call.to}; the pages between moved by one.`,
          done: `Moved page ${call.page} to ${call.to}`,
        };
      }
      case "add_table": {
        const page = pageAt(call.page);
        if (!page) break;
        const { width, height } = page.geometry;
        const rows = call.cells.length;
        const cols = call.cells[0]?.length ?? 1;
        const x = (call.x ?? 0.08) * width;
        const y = (call.y ?? 0.08) * height;
        const w = Math.max(cols * 60, Math.min((call.width ?? 0.84) * width, width - x));
        const table = makeTable({
          id: nextTableId(doc),
          x,
          y,
          w,
          h: rows * 44,
          rows,
          cols,
          color: "#1a1a1a",
          textColor: "#1a1a1a",
          header: call.header,
        });
        call.cells.forEach((row, r) => row.forEach((cell, c) => setCellText(table, r, c, cell)));
        apply(new AddTable(page.id, table));
        return {
          text: `Added a ${rows}×${cols} table on page ${call.page}.`,
          done: `Added a table on page ${call.page}`,
        };
      }
      case "add_practice_page": {
        if (this.isSinglePage) return { text: "This note is a single page.", isError: true };
        const insert = pageToInsertAfter(doc, call.after - 1);
        if (!insert) break;
        const { page } = insert;
        const { width, height } = page.geometry;
        const parts: Command[] = [new AddPage(insert.index, page)];
        if (call.title) parts.push(new SetPageTitle(page, call.title));
        // Ids counted on from the notebook's highest, one per box.
        let next = Number(nextElementId(doc, "t").slice(1));
        const box = (y: number, text: string, fontSize: number, bold = false): TextBoxElement => ({
          id: `t${next++}`,
          x: width * 0.08,
          y,
          w: width * 0.84,
          text,
          color: "#1a1a1a",
          fontSize,
          ...(bold ? { bold: true } : {}),
        });
        let top = height * 0.06;
        if (call.title) {
          parts.push(new AddTextBoxToPage(page.id, box(top, call.title, 30, true)));
          top += 60;
        }
        // Each question gets an even share of what is left, to answer under it.
        const slot = (height * 0.96 - top) / call.questions.length;
        call.questions.forEach((question, i) => {
          parts.push(
            new AddTextBoxToPage(page.id, box(top + i * slot, `${i + 1}. ${question}`, 22)),
          );
        });
        apply(new CompositeCommand("Add practice page", parts));
        surface.goToPage(insert.index, true);
        return {
          text:
            `Added practice page ${insert.index + 1} with ${call.questions.length} ` +
            `question${call.questions.length === 1 ? "" : "s"}, on the same paper as page ${call.after}.`,
          done: `Added practice page ${insert.index + 1}`,
        };
      }
      case "mark_area": {
        const page = pageAt(call.page);
        if (!page) break;
        const { width, height } = page.geometry;
        const x0 = call.x * width;
        const y0 = call.y * height;
        const x1 = (call.x + call.width) * width;
        const y1 = (call.y + call.height) * height;
        const parts: Command[] = [
          new AddStrokeToPage(page.id, markStroke(doc, call.shape, x0, y0, x1, y1)),
        ];
        if (call.comment) {
          parts.push(new AddComment(page, this.aiComment(doc, page, x1, y0, call.comment)));
        }
        apply(new CompositeCommand("Mark", parts));
        const what =
          call.shape === "highlight" ? "Highlighted" : call.shape === "box" ? "Boxed" : "Circled";
        return {
          text: `${what} that part of page ${call.page}${call.comment ? ", with the comment beside it" : ""}.`,
          done: `${what} part of page ${call.page}${call.comment ? " and commented" : ""}`,
        };
      }
      case "add_comment": {
        const page = pageAt(call.page);
        if (!page) break;
        const { width, height } = page.geometry;
        apply(
          new AddComment(
            page,
            this.aiComment(doc, page, call.x * width, call.y * height, call.text),
          ),
        );
        return {
          text: `Pinned the comment on page ${call.page}; the user opens it by tapping its marker.`,
          done: `Commented on page ${call.page}`,
        };
      }
      default:
        return { text: "That tool is not here.", isError: true };
    }
    return { text: "That page is not in the notebook.", isError: true };
  }

  /** A comment by the AI at page point (`x`, `y`), kept on the page. */
  private aiComment(doc: InkDocument, page: Page, x: number, y: number, text: string): PageComment {
    return {
      id: nextCommentId(doc),
      x: Math.min(Math.max(0, x), page.geometry.width),
      y: Math.min(Math.max(0, y), page.geometry.height),
      text: text.slice(0, MAX_COMMENT_LENGTH),
      author: "ai",
      created: Date.now(),
    };
  }

  /**
   * The notebook's text, page by page, for searching: its text boxes, the
   * note's text layer, and the transcript sidecar, beside the note first
   * (where the server keeps one) and then in the notebook's Transcripts.
   */
  async notebookTextIndex(): Promise<PageText[]> {
    const note = this.file;
    let sidecar: string | null = null;
    const sidecarFile = note
      ? ([transcriptSidecarPath(note.path), folderNotebookSidecarPath(note.path)]
          .map((path) => (path ? this.app.vault.getFileByPath(path) : null))
          .find((file) => file !== null) ?? null)
      : null;
    if (sidecarFile) {
      try {
        sidecar = await this.app.vault.cachedRead(sidecarFile);
      } catch {
        // Not synced yet or unreadable: search what the note itself holds.
      }
    }
    const doc = this.surface?.document ?? this.doc;
    return collectPageText(doc.pages, readTextSection(this.noteBody), sidecar);
  }

  /**
   * Where this notebook keeps saved chats: its own setting (a new notebook
   * with its own folder sets it to that folder's AI chats), else "AI chats" beside it.
   */
  private chatsFolder(): string {
    return this.attachmentFolder("chats") ?? chatsFolderFor(this.file?.path ?? "");
  }

  private async collectAskPages(indexes: readonly number[]): Promise<AskPagesResult> {
    const images: ChatImage[] = [];
    const pageNumbers: number[] = [];
    for (const index of indexes) {
      const page = this.doc.pages[index];
      if (!page) continue;
      const rendered = await this.renderForAi(page);
      if (!rendered) continue;
      images.push({ base64: rendered.base64, mimeType: "image/png" });
      pageNumbers.push(index + 1);
    }
    return { images, pageNumbers, totalPages: this.doc.pages.length };
  }

  /** Pin a comment to page `index` at `at`, one undoable step. Resolves to it, or null. */
  private addComment(
    index: number,
    at: { x: number; y: number },
    text: string,
    author: "you" | "ai",
  ): PageComment | null {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page || this.isProtected() || !text.trim()) return null;
    const comment: PageComment = {
      id: nextCommentId(surface.document),
      x: Math.min(Math.max(0, at.x), page.geometry.width),
      y: Math.min(Math.max(0, at.y), page.geometry.height),
      text: text.trim().slice(0, MAX_COMMENT_LENGTH),
      author,
      created: Date.now(),
    };
    surface.applyCommand(new AddComment(page, comment));
    this.requestSave();
    return comment;
  }

  private openScopedDialog<T extends { open(): void; close(): void }>(
    resources: Resources | undefined,
    create: (closed: () => void) => T,
  ): T {
    let owned: Disposable | null = null;
    let closed = false;
    const dialog = create(() => {
      closed = true;
      owned?.dispose();
    });
    dialog.open();
    if (resources && !closed) owned = resources.add({ dispose: () => dialog.close() });
    return dialog;
  }

  private startComment(index: number, at: { x: number; y: number }, resources?: Resources): void {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page || this.isProtected()) return;
    const revision = this.pluginRevision;
    this.openScopedDialog(
      resources,
      (closed) =>
        new CommentModal(
          this.app,
          null,
          index + 1,
          {
            save: (text) => {
              if (
                resources?.signal.aborted ||
                this.surface !== surface ||
                this.pluginRevision !== revision ||
                this.isProtected()
              )
                return;
              const current = surface.document.pages.indexOf(page);
              if (current >= 0) this.addComment(current, at, text, "you");
            },
          },
          closed,
        ),
    );
  }

  /** A comment's marker was tapped: read it, edit it, resolve or delete it. */
  private openComment(index: number, comment: PageComment, resources?: Resources): void {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page?.comments?.includes(comment)) return;
    if (!resources || this.isProtected()) {
      this.openScopedDialog(
        resources,
        (closed) => new CommentModal(this.app, comment, index + 1, {}, closed),
      );
      return;
    }
    let revision = this.pluginRevision;
    const apply = (command: Command): void => {
      if (
        resources.signal.aborted ||
        this.surface !== surface ||
        this.pluginRevision !== revision ||
        !surface.document.pages.includes(page) ||
        !page.comments?.includes(comment) ||
        this.isProtected()
      )
        return;
      surface.applyCommand(command);
      revision = this.pluginRevision;
      this.requestSave();
    };
    this.openScopedDialog(
      resources,
      (closed) =>
        new CommentModal(
          this.app,
          comment,
          index + 1,
          {
            save: (text) => apply(new SetCommentText(page, comment, text)),
            resolve: (resolved) => apply(new SetCommentResolved(page, comment, resolved)),
            remove: () => apply(new RemoveComment(page, comment)),
          },
          closed,
        ),
    );
  }

  /** An answer as a text box near the top of what is in view on the current page. */
  private insertAnswer(text: string): boolean {
    const surface = this.surface;
    if (!surface || !text.trim() || this.isProtected()) return false;
    const index = surface.currentPage;
    const page = surface.document.pages[index];
    if (!page) return false;
    const frame = textBoxFrame(page.geometry, surface.visiblePageRect(index));
    const box: TextBoxElement = {
      id: nextElementId(surface.document, "t"),
      x: frame.x,
      y: frame.y,
      w: frame.w,
      text,
      color: "#1a1a1a",
      fontSize: 22,
    };
    surface.applyCommand(new AddTextBoxToPage(page.id, box));
    return true;
  }

  // --- Generate image -------------------------------------------------------

  /** Open "Generate image" (the AI menu and the image menu both lead here). */
  openGenerateImage(): void {
    this.plugin.runPluginCommand("cloud-ai/generate-image", this.pluginView);
  }

  prepareImageGeneration(active: () => boolean, resources: Resources): ImageGeneration | null {
    if (this.isProtected()) return null;
    const config = this.plugin.imageAiConfig();
    if (!config) {
      new Notice("FolioWorks: choose an image service in settings first.");
      return null;
    }
    const target = { vendor: config.vendor, baseUrl: "" };
    let closed = false;
    let authorized = false;
    const current = (): boolean => active() && !closed;
    return {
      get current() {
        return current();
      },
      show: (generate) => {
        if (!current()) return;
        let owned: Disposable | null = null;
        const modal = new GenerateImageModal(
          this.app,
          {
            target: targetLabel(target),
            pageNumber: (this.surface?.currentPage ?? 0) + 1,
            aspect: this.settings.imageAspect,
            generate,
          },
          () => {
            closed = true;
            owned?.dispose();
          },
        );
        owned = resources.add({
          dispose: () => {
            if (!closed) modal.close();
          },
        });
        modal.open();
      },
      configure: (aspect) => {
        if (!current()) return;
        this.settings.imageAspect = aspect;
        void this.plugin.saveSettings();
      },
      confirm: async () => {
        authorized = false;
        if (current())
          authorized = await this.plugin.confirmAiSend(
            target,
            "Generating an image",
            "the description you typed",
          );
        return authorized && current();
      },
      generate: (prompt, aspect) => {
        if (!current() || !authorized) throw new Error("Image generation is not authorized.");
        authorized = false;
        return generateImage(config, prompt, aspect);
      },
      place: (picture, prompt) => this.placeGeneratedImage(picture, prompt, current),
    };
  }

  /**
   * Save a generated picture and place it on the page being read, through
   * the same `insertImageBytes` every other picture uses (downscaled if it
   * needs to be, saved as an attachment, one undoable `InsertImage`,
   * selected).
   */
  private async placeGeneratedImage(
    picture: GeneratedPicture,
    prompt: string,
    current: () => boolean,
  ): Promise<void> {
    const { bytes } = picture;
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const name = generatedImageName(prompt, new Date(), picture.mimeType);
    const placed = await this.insertImageBytes(
      buffer as ArrayBuffer,
      picture.mimeType,
      name,
      {},
      current,
    );
    if (placed) new Notice(`FolioWorks: picture saved to ${placed.path}.`);
  }

  /**
   * Read pages on this device for search and the text layer, a moment after
   * writing stops (`device-reading.ts` picks the page): one page at a time,
   * the page in view first, never while the pen is down, never replacing a
   * transcription.
   */
  /** Prepare a page read; the handwriting plugin owns scheduling and retries. */
  prepareBackgroundReading(active: () => boolean): BackgroundStep | null {
    const guard = this.plugin.readingGuard;
    const file = this.file;
    const surface = this.surface;
    const path = file?.path;
    if (
      !active() ||
      this.settings.handwritingOnDevice === false ||
      this.guard.locked ||
      !surface ||
      !path ||
      guard.paused
    )
      return null;
    if (this.deviceBusy) return { kind: "wait" };
    if (this.penIsDown) return { kind: "wait" };
    const doc = this.doc;
    const step = nextDeviceStep({
      pages: doc.pages,
      keys: pageKeys(doc.pages),
      entries: transcriptSources(readTextSection(this.noteBody)),
      hashOf: pageContentHash,
      read: this.deviceRead,
      skip: guard.skipped(path),
      current: surface.currentPage,
    });
    if (!step) return null;
    const hash = pageContentHash(step.page);
    const current = (): boolean =>
      active() &&
      this.settings.handwritingOnDevice !== false &&
      !this.guard.locked &&
      this.doc === doc &&
      this.file === file &&
      this.surface === surface &&
      doc.pages.includes(step.page) &&
      pageContentHash(step.page) === hash;
    if (step.kind === "clear")
      return {
        kind: "clear",
        apply: () => {
          if (current()) this.writeTranscripts([{ key: step.key, text: "", hash: "" }]);
        },
      };
    this.deviceBusy = true;
    const mark = { path, key: step.key, hash: step.hash, page: doc.pages.indexOf(step.page) + 1 };
    let marked = false;
    let finished = false;
    let reading: PageReading | null = null;
    return {
      kind: "read",
      get current() {
        return !finished && current();
      },
      load: async () => {
        if (current() && !finished) await this.plugin.handwriting.model();
      },
      begin: () => {
        if (current() && !finished && !marked) {
          guard.begin(mark);
          marked = true;
        }
      },
      read: async () => {
        if (current() && !finished)
          reading = await this.plugin.handwriting.readPage(step.page.strokes, this.wordsChecked);
      },
      fail: () => {
        if (marked && !finished && current()) guard.fail(mark);
      },
      commit: async () => {
        if (!current() || finished || !reading) return;
        this.deviceRead.set(step.key, step.hash);
        const entry = transcriptSources(readTextSection(this.noteBody)).get(step.key);
        if (!entry || entry.device) {
          this.writeTranscripts([
            { page: step.page, text: readingText(reading), hash: step.hash, device: true },
          ]);
        }
      },
      links: () =>
        current() && !finished && reading
          ? this.prepareHandwrittenLinks(step.page, reading, current)
          : null,
      wordCheck: () => {
        if (!current() || finished || !reading) return null;
        if (!this.wordsChecked) this.keepReading(step.page, step.hash, reading);
        return this.makeWordCheck(step.page, step.hash, current, reading, false);
      },
      finish: () => {
        if (finished) return;
        finished = true;
        if (marked) guard.end();
        this.deviceBusy = false;
      },
    };
  }

  /**
   * Look for `[[links]]` written by hand on a page just read: each line with
   * a bracket in it is read again word by word, and the links found are
   * offered on the page (`handwritten-links.ts`).
   */
  // --- Words it may have misread ------------------------------------------------

  /** Whether misread words are underlined (needs reading on the device). */
  private get wordsChecked(): boolean {
    const settings = this.plugin.settings as GoodObsidianSettings | undefined;
    return settings?.checkHandwrittenWords === true && settings.handwritingOnDevice !== false;
  }

  /**
   * Corrections were switched on or off (the AI menu, the settings): check
   * the page in view now, or take every underline away at once.
   */
  wordCheckingChanged(): void {
    if (!this.wordsChecked) this.clearWordChecks();
    for (const listener of [...this.wordCheckListeners]) listener();
  }

  watchWordChecking(listener: () => void): Disposable {
    this.wordCheckListeners.add(listener);
    return {
      dispose: () => {
        this.wordCheckListeners.delete(listener);
        this.clearWordChecks();
      },
    };
  }

  private clearWordChecks(): void {
    this.wordPopover?.close();
    for (const id of this.checkedWords.keys()) this.surface?.setWordFlags(id, []);
    this.checkedWords.clear();
  }

  /** Prepare the current page for plugin-owned word checking. */
  prepareWordCheck(active: () => boolean): WordCheckStep | null {
    const surface = this.surface;
    const page = surface?.document.pages[surface.currentPage];
    if (!active() || !this.file || !surface || !page || !this.wordsChecked || this.guard.locked)
      return null;
    const hash = pageContentHash(page);
    if (this.checkedWords.get(page.id)?.hash === hash) return null;
    if (this.deviceBusy || this.penIsDown) return { kind: "wait" };
    this.deviceBusy = true;
    return this.makeWordCheck(page, hash, active, null, true);
  }

  private makeWordCheck(
    page: Page,
    hash: string,
    active: () => boolean,
    initial: PageReading | null,
    ownsReader: boolean,
  ): WordCheckJob | null {
    const file = this.file;
    const surface = this.surface;
    const doc = this.doc;
    if (!file || !surface || !this.wordsChecked) return null;
    let finished = false;
    let reading = initial;
    let checked: CheckedPage | null = null;
    let flagged: ReadWord[] = [];
    const current = (): boolean =>
      !finished &&
      active() &&
      this.wordsChecked &&
      !this.guard.locked &&
      this.file === file &&
      this.surface === surface &&
      this.doc === doc &&
      doc.pages.includes(page) &&
      pageContentHash(page) === hash;
    return {
      kind: "check",
      get current() {
        return current();
      },
      read: async () => {
        if (current() && !reading)
          reading = await this.plugin.handwriting.readPage(page.strokes, true);
      },
      classify: async () => {
        if (!current() || !reading) return;
        this.keepReading(page, hash, reading);
        checked = { hash, words: readWords(reading.lines) };
        this.checkedWords.set(page.id, checked);
        flagged = await this.plugin.wordCheck.flags(file.path, page.id, checked.words);
      },
      apply: () => {
        if (current() && checked && this.checkedWords.get(page.id) === checked)
          surface.setWordFlags(
            page.id,
            flagged.map((word) => word.strokeIds),
          );
      },
      suggest: async () => {
        if (!current() || !reading || !checked) return;
        const suggestions = await this.suggestFor(reading, flagged);
        if (current() && this.checkedWords.get(page.id) === checked)
          checked.suggestions = suggestions;
      },
      finish: () => {
        if (finished) return;
        if (!current() && checked && this.checkedWords.get(page.id) === checked)
          this.checkedWords.delete(page.id);
        finished = true;
        if (ownsReader) this.deviceBusy = false;
      },
    };
  }

  /**
   * The list words each flagged word's ink fits best (lexicon.ts), worked
   * out now so a tap opens its menu at once. Empty when there is no list or
   * the page was not kept.
   */
  private async suggestFor(
    reading: PageReading,
    flagged: readonly ReadWord[],
  ): Promise<Map<string, LexiconSuggestion | null>> {
    const out = new Map<string, LexiconSuggestion | null>();
    const lexicon = this.plugin.wordCheck.lexicon();
    const located = flagged.filter((w) => w.at);
    if (reading.id === undefined || !lexicon || located.length === 0) return out;
    const items = located.map((w) => {
      const at = w.at as NonNullable<ReadWord["at"]>;
      return { line: at.line, text: reading.lines[at.line].text, start: at.start, end: at.end };
    });
    try {
      const results = await this.plugin.handwriting.suggest(reading.id, items, lexicon);
      located.forEach((w, i) => out.set(strokeKey(w.strokeIds), results?.[i] ?? null));
    } catch {
      // No suggestions: the menu offers the other answers.
    }
    return out;
  }

  /** Remember a page's reading, so lassoed ink on it can use its words. */
  private keepReading(page: Page, hash: string, reading: PageReading): PageWords {
    const entry: PageWords = {
      hash,
      words: readWords(reading.lines),
      read: new Set(reading.lines.flatMap((line) => line.strokeIds)),
      lines: reading.lines.map((line) => line.text),
      readLines: reading.lines.map((line) => ({ text: line.text, words: line.words })),
      id: reading.id,
    };
    this.pageReadings.set(page.id, entry);
    const variables = new Map<string, string>();
    for (const line of entry.lines) {
      const note = calculateNote(line, variables);
      if (note.kind === "assignment") variables.set(note.name, note.expression);
    }
    this.calculationVariables?.set(page.id, variables);
    return entry;
  }

  /** Subscribe the plugin to taps on underlined words for this view. */
  watchWordCorrections(
    active: () => boolean,
    resources: Resources,
    listener: (word: WordCorrection) => void,
  ): Disposable {
    const tapped = (index: number, ids: string[], at: { x: number; y: number }): void => {
      const word = this.prepareWordCorrection(index, ids, at, active, resources);
      if (word) listener(word);
    };
    this.wordCorrectionListeners.add(tapped);
    return { dispose: () => this.wordCorrectionListeners.delete(tapped) };
  }

  private askAboutWord(index: number, ids: string[], at: { x: number; y: number }): void {
    for (const listener of [...this.wordCorrectionListeners]) listener(index, ids, at);
  }

  private prepareWordCorrection(
    index: number,
    strokeIds: string[],
    at: { x: number; y: number },
    active: () => boolean,
    resources: Resources,
  ): WordCorrection | null {
    const file = this.file;
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!file || !surface || !page || !active()) return null;
    const checked = this.checkedWords.get(page.id);
    const key = strokeKey(strokeIds);
    const word = checked?.words.find((w) => strokeKey(w.strokeIds) === key);
    if (!checked || !word) return null;
    const ids = new Set(strokeIds);
    const strokes = page.strokes.filter((stroke) => ids.has(stroke.id));
    const suggestion = checked.suggestions?.get(key) ?? null;
    const asked = { note: file.path, pageId: page.id, word, strokes, suggestion };
    const doc = this.doc;
    const hash = pageContentHash(page);
    const activePage = surface.currentPage;
    const current = (): boolean =>
      active() &&
      this.file === file &&
      this.doc === doc &&
      this.surface === surface &&
      surface.currentPage === activePage &&
      this.wordsChecked &&
      surface.document.pages[index] === page &&
      pageContentHash(page) === hash &&
      this.checkedWords.get(page.id) === checked;
    return {
      read: word.text,
      suggestions: suggestion?.words ?? [],
      margin: suggestion?.margin ?? null,
      threshold: SUGGEST_MARGIN,
      get current() {
        return current();
      },
      replace: (text) => replaceCore(word.text, text),
      show: (content) => {
        if (!current()) return;
        this.wordPopover?.close();
        surface.setActiveWordFlag(page.id, strokeIds);
        let owned: Disposable | null = null;
        const popover = new WordPopover(at, { read: word.text, ...content }, () => {
          if (this.surface === surface) surface.setActiveWordFlag(null);
          if (this.wordPopover === popover) this.wordPopover = null;
          owned?.dispose();
        });
        this.wordPopover = popover;
        owned = resources.add({ dispose: () => popover.close() });
      },
      edit: (submit) => {
        if (!current()) return;
        let owned: Disposable | null = null;
        let closed = false;
        const modal = new WordCorrectionModal(
          this.app,
          word.text,
          (text) => {
            if (current()) submit(text);
          },
          () => {
            closed = true;
            owned?.dispose();
          },
        );
        modal.open();
        if (!closed)
          owned = resources.add({
            dispose: () => {
              if (!closed) modal.close();
            },
          });
      },
      answer: async (kind, text) => {
        if (!current()) return;
        await this.plugin.wordCheck.record(asked, kind, text);
        if (!current()) return;
        const flagged = await this.plugin.wordCheck.flags(file.path, page.id, checked.words);
        if (current())
          surface.setWordFlags(
            page.id,
            flagged.map((w) => w.strokeIds),
          );
      },
    };
  }

  private prepareHandwrittenLinks(
    page: Page,
    reading: PageReading,
    active: () => boolean,
  ): HandwrittenLinkJob | null {
    const surface = this.surface;
    if (!surface) return null;
    const doc = this.doc;
    const hash = pageContentHash(page);
    const ink = new Map(inkForReading(page.strokes).map((s) => [s.id, s]));
    const found: HandwrittenLink[] = [];
    const current = (): boolean =>
      active() &&
      this.surface === surface &&
      this.doc === doc &&
      doc.pages.includes(page) &&
      pageContentHash(page) === hash;
    return {
      get current() {
        return current();
      },
      lines: reading.lines.map(({ text, greedy }) => ({ text, greedy })),
      read: async (index) => {
        if (!current()) return;
        const line = reading.lines[index];
        if (!line) return;
        const groups = line.words
          .map((word) => word.flatMap((id) => ink.get(id) ?? []))
          .filter((group) => group.length > 0);
        if (groups.length === 0) return;
        const words = await this.plugin.handwriting.readGroups(groups);
        if (!current()) return;
        found.push(
          ...findHandwrittenLinks(
            words.map((word, i) => ({
              text: word.text,
              greedy: word.greedy,
              strokeIds: groups[i].map((stroke) => stroke.id),
            })),
          ),
        );
      },
      apply: () => {
        if (current()) surface.setLinkSuggestions(page.id, found);
      },
    };
  }

  /**
   * Open or close the text layer. Opening shows the body as it is now and
   * puts the cursor in it; the pages then lay out in the height that is left.
   */
  toggleTextPanel(): void {
    this.textPanelOpen = !this.textPanelOpen;
    const panel = this.textPanel;
    if (!panel) return;
    panel.setOpen(this.textPanelOpen);
    if (this.textPanelOpen) {
      panel.load(this.noteBody);
      panel.field.focus();
    }
    this.surface?.layout();
  }

  // --- Building the view -----------------------------------------------------

  private buildDom(): void {
    const root = this.contentEl;
    root.empty();
    root.addClass("finenotes-x-view");
    root.toggleClass("theme-dark", this.shownPaper().night === true);
    root.toggleClass("theme-light", this.shownPaper().night !== true);

    // Ink colours are absolute: pages are paper-white whatever Obsidian's
    // theme, so the default ink must not follow the theme either (dark ink
    // turned white on a dark theme would vanish on the page). How dark the
    // paper is, is chosen per notebook, in the toolbar.
    const palette = [...PALETTE, ...this.settings.customColors];
    this.toolbar = new Toolbar(
      root,
      palette,
      SIZES,
      this.toolState,
      {
        returnToPenOnReselect: () => this.settings.returnToPenOnReselect === true,
        onToolChange: (tool) => {
          this.surface?.setTool(tool);
          if (tool === "text" && this.surface) this.plugin.offerTextHint(this.surface);
        },
        // The toolbar writes colour and size into the shared tool state,
        // which is where the surface reads them; the pen is remembered for
        // the next notebook (FineNotes#24).
        onColorChange: (color) => {
          if (!this.toolbar?.isFavoritePenSelected()) {
            this.settings.recentPenColors = rememberWheelColor(
              this.settings.recentPenColors ?? this.settings.recentColors,
              color,
            );
            void this.plugin.saveSettings();
          }
          this.surface?.refreshPenCursor();
          this.rememberPen();
        },
        onSizeChange: () => {
          this.surface?.refreshPenCursor();
          this.rememberPen();
        },
        onPressureToggle: () => this.updateSidebarRendering(),
        pressureAllowed: () => this.settings.pressureWidth,
        onUndo: () => this.surface?.undo(),
        onRedo: () => this.surface?.redo(),
        onClear: () => this.clearPage(),
        onPenTypeChange: () => {
          this.toolbar?.syncActive();
          this.surface?.refreshPenCursor();
          this.rememberPen();
        },
        savedPens: () => savedPensOf(this.settings.savedPens),
        onSavePen: (pen) =>
          this.plugin.saveSavedPens(addSavedPen(savedPensOf(this.settings.savedPens), pen)),
        onEditPens: () => this.plugin.openSettingsTab(),
        sizePreviewScales: () => this.surface?.sizePreviewScales() ?? { pen: 1, eraser: 1 },
        onToggleThumbnails: () => this.toggleSidebar(),
        onTextStyle: (patch) => this.surface?.applyTextStyle(patch),
        onTextList: (kind) => void this.surface?.applyTextList(kind),
        onTextDelete: () => void this.surface?.deleteEditingTextBox(),
        onPenAutoShapeChange: (enabled) => this.plugin.savePenAutoShape(enabled),
        onPenGesturesChange: (gestures) => this.plugin.savePenGestures(gestures),
        onShapeColorChange: (color) => {
          this.surface?.refreshPenCursor();
          this.plugin.saveShapeColor(color);
        },
        onShapeStyleChange: (style) => this.plugin.saveShapeStyle(style),
        onTableHeaderChange: (on) => this.plugin.saveTableHeader(on),
        onRecentColors: (colors) => this.plugin.saveRecentColors(colors),
        onPickFromPage: (done) => {
          if (this.surface) this.surface.pickColorFromPage(done);
          else done(null);
        },
        onPenColors: (colors) => this.plugin.savePenColors(colors),
        onPenInks: (inks) => this.plugin.savePenInks(inks),
        onPenStabilization: (all) => this.plugin.savePenStabilization(all),
        onTextToolChange: (style, pinned, dragSize) =>
          this.plugin.saveTextTool(style, pinned, dragSize),
        onLock: () => {
          this.surface?.startLockRectangle();
          this.toolbar?.setState(this.toolState);
        },
        onSmartClip: () => this.surface?.startSmartClip(),
        onPaste: () => this.surface?.pasteFromClipboard(),
        favoriteColors: () => this.settings.recentPenColors ?? this.settings.recentColors,
        favoritePins: () => this.settings.colorWheelPins,
        onFavoritePins: (pins) => {
          this.settings.colorWheelPins = pins;
          void this.plugin.saveSettings();
        },
        onPenMenu: () => this.togglePencilMenu(),
        // Inside the tap: the microphone is only granted from a user gesture.
        onRecord: () => this.audio?.toggleRecording(),
        onSettings: () => this.openNoteSettings(),
        onPluginSettings: () => this.plugin.openSettingsTab(),
        onShare: () => this.exportPdf(),
        onSearch: () => {
          this.plugin.runPluginCommand("search/open", this.pluginView);
        },
        onStripAction: (id, anchor) => this.runStripAction(id, anchor),
        stripActionEnabled: (id) => this.stripActionEnabled(id),
        toolbarItems: () => this.settings.toolbarItems,
        pluginItems: () => this.plugin.pluginToolbar.items(),
        onPluginItem: (id) => this.plugin.runPluginToolbarItem(id, this.pluginView),
        onPluginOptions: (id) => this.plugin.pluginToolbar.get(id)?.showOptions?.(this.pluginView),
        pluginItemActive: (id) =>
          this.plugin.pluginToolbar.get(id)?.isActive?.(this.pluginView) ?? false,
        onEditToolbar: () =>
          new ToolbarEditorModal(
            this.app,
            this.settings.toolbarItems,
            (items) => {
              this.plugin.saveToolbarItems(items);
            },
            (visible) => {
              if (visible && !this.customizePreviewActive) {
                this.customizePreviewActive = true;
                this.customizeMenuWasVisible = this.writingControls?.menuVisible ?? false;
                this.writingControls?.setMenuVisible(true);
              } else if (!visible && this.customizePreviewActive) {
                this.customizePreviewActive = false;
                this.writingControls?.setMenuVisible(this.customizeMenuWasVisible);
              }
            },
            () => savedPensOf(this.settings.savedPens),
            () => this.plugin.openSettingsTab(),
            () => this.plugin.pluginToolbar.items(),
          ).open(),
        onPillPlaced: () => this.surface?.placeToasts(),
      },
      {
        defaultSize: this.settings.defaultSize,
        reservedColors: [this.settings.defaultColor, ...this.settings.customColors],
      },
    );
    // The gear's dot while a newer FineNotes is out, and "Update available"
    // under it until it is tapped or closed, once per version (update-notice.ts).
    const updates = this.plugin.updates;
    const markUpdate = (): void => {
      this.toolbar?.setUpdateMark(updates.available);
      const version = updates.pendingAnnouncement();
      if (!version) return;
      // After the bar is laid out; if it is not yet, the next change or open says it.
      window.setTimeout(() => {
        if (updates.pendingAnnouncement() !== version) return;
        this.toolbar?.showUpdateTip(
          () => {
            updates.announced(version);
            this.plugin.openSettingsTab();
          },
          () => updates.announced(version),
        );
      }, UPDATE_TIP_DELAY_MS);
    };
    markUpdate();
    this.unwatchUpdates?.();
    this.unwatchUpdates = updates.subscribe(markUpdate);

    const pdfCache = new PdfBackdropCache(this.app);
    this.pdfCache = pdfCache;
    // PDF pages render in the shared background worker once it is up (and
    // on this thread until then, or for good if it cannot start here).
    if (!this.pdfWorkerHeld) {
      this.pdfWorkerHeld = true;
      void acquirePdfWorker().then((worker) => {
        if (worker && this.pdfCache === pdfCache) {
          pdfCache.setWorker(worker);
          this.surface?.refreshPdfDetail();
        }
      });
    }
    this.backdrops = new VaultBackdropRenderer(this.pdfCache);
    this.thumbBackdrops = new VaultBackdropRenderer(this.pdfCache);
    this.thumbBackdrops.setDeviceScale(thumbnailRasterScale(window.devicePixelRatio || 1));
    this.images = new VaultImageCache(this.app);

    const body = root.createDiv({ cls: "finenotes-x-body" });
    this.sidebar = new PageSidebar(
      body,
      {
        // A tapped thumbnail glides to its page, as GoodNotes does; from the
        // overview, which covered the page, it is simply there.
        onSelectPage: (index, fromOverview) => this.surface?.goToPage(index, !fromOverview),
        onPageAction: (action, index) => this.pageAction(action, index),
        pageActions: (index) => this.plugin.pluginPageActions.items(this.pluginView, index),
        sectionActions: (index, section) =>
          this.plugin.pluginPageActions.sectionItems(this.pluginView, index, section),
        onPageMenu: (anchor, entries) => this.toolbar?.openActionMenu(anchor, entries),
        onSelectSection: (index, section, fromOverview) =>
          this.surface?.goToPagePoint(index, section.y, !fromOverview),
        onAddPage: (anchor) =>
          this.plugin.pluginPageActions
            .items(this.pluginView, this.doc.pages.length - 1)
            .find((action) => action.slot === "add-page")
            ?.run(anchor),
        onClose: () => {
          if (this.sidebar?.isOpen) this.toggleSidebar();
        },
        canEdit: () => !this.isProtected(),
        onMovePages: (indexes, gap) => this.movePages(indexes, gap),
        onSelectionAction: (action, indexes) => this.selectionAction(action, indexes),
        // The options pill floats over the page, which the overview covers.
        pageSnapshot: () => this.surface?.snapshotPage() ?? null,
        onOverviewChange: (open) => {
          root.toggleClass("finenotes-x-overview-open", open);
          if (!open) this.closeSidebarAfterOverview();
        },
        listFiles: (kind) => this.listNotebookFiles(kind),
        onOpenFile: (kind, row) => this.openNotebookFile(kind, row),
        onFileKind: (kind) => (lastFileKind = kind),
      },
      this.sidebarRendering(this.thumbBackdrops),
    );
    this.sidebar.setFileKind(lastFileKind);
    this.sidebar.setDocument(this.doc);
    // Between the page sidebar and the page, which it pushes aside.
    this.chatPanel = new AskChatPanel(this.app, body, {
      host: () => this.askHost(),
      onClose: () => this.setChatPanel(false),
      switchLayout: () => {
        this.setChatPanel(false);
        this.setAskLayout("window");
        this.openAsk();
      },
    });

    this.surface = new InkSurface(
      body,
      this.doc,
      this.toolState,
      {
        desynchronizedCanvas: this.settings.desynchronizedCanvas,
        highlighterAlpha: this.settings.highlighterAlpha,
        debug: this.showHud,
        palette,
        paper: this.shownPaper(),
      },
      {
        penStart: (job) => {
          const binding = this.penStart;
          if (binding?.current()) binding.run(job);
        },
        penGesturePolicy: (context) => {
          const binding = this.penGesturePolicy;
          return !!binding?.current() && binding.decide(context);
        },
        eraserDab: (job) => {
          const binding = this.eraserDab;
          return !!binding?.current() && binding.run(job);
        },
        eraserGesture: (job) => {
          const binding = this.eraserGesture;
          if (binding?.current()) binding.run(job);
        },
        shapePreset: (job) => {
          const binding = this.shapePreset;
          if (binding?.current()) binding.run(job);
        },
        selectionGesture: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.gesture(job);
        },
        selectionFinish: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.finish(job);
        },
        selectionStart: (context) => {
          const binding = this.selectionGesture;
          return binding?.current() ? binding.handler.start(context) : null;
        },
        selectionMove: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.move(job);
        },
        selectionTap: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.tap(job);
        },
        selectionCollect: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.collect(job);
        },
        selectionEdit: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.edit(job);
        },
        selectionTransform: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.transform(job);
        },
        selectionCommit: (job) => {
          const binding = this.selectionGesture;
          if (binding?.current()) binding.handler.commit(job);
        },
        selectionCopy: (job) => {
          const binding = this.selectionGesture;
          return binding?.current() ? binding.handler.copy(job) : false;
        },
        selectionPaste: (job) => {
          const binding = this.selectionGesture;
          if (!binding?.current()) return undefined;
          return (
            binding.handler.paste(job) && this.selectionGesture === binding && binding.current()
          );
        },
        rulerPointer: (context) => {
          const binding = this.rulerPointer;
          return binding?.current() ? binding.handler.start(context) : "free";
        },
        rulerMove: (job) => {
          const binding = this.rulerPointer;
          if (binding?.current()) binding.handler.move(job);
        },
        rulerFinish: (job) => {
          const binding = this.rulerPointer;
          if (binding?.current()) binding.handler.finish(job);
        },
        rulerTouch: (job) => {
          const binding = this.rulerPointer;
          if (binding?.current()) binding.handler.touch(job);
        },
        onRecentColors: (colors) => this.plugin.saveRecentColors(colors),
        prepareStickerSave: (selected) => this.prepareStickerSave(selected),
        editingActions: (state, operations, current) => {
          const surface = this.surface;
          const revision = this.pluginRevision;
          return this.plugin.pluginEditingActions.actions(
            this.pluginView,
            state,
            operations,
            () => this.surface === surface && this.pluginRevision === revision && current(),
          );
        },
        onEditGraph: (pageId, graph, resources) => this.editGraph(pageId, graph, resources),
        editRevision: () => this.encoder.edits,
        onChange: (pages, cause = "edit") => {
          if (this.surface) {
            this.sidebar?.setDocument(this.surface.document);
            this.writingControls?.setScrollDirection(scrollDirectionOf(this.surface.document));
          }
          // Undoing or redoing "Convert to notebook" flips `single`.
          this.syncSingle();
          // …and undo can take a recording off the note, or bring one back.
          this.audio?.syncChrome();
          this.requestSaveOf(pages);
          const relinked = this.relinkMovedFiles(false);
          this.pluginDocumentChanged(relinked ? undefined : pages, cause);
        },
        onSelectionChange: (pageId, selected) => {
          const matches = pageId
            ? (this.surface?.document.pages.flatMap((page, index) =>
                page.id === pageId ? [index] : [],
              ) ?? [])
            : [];
          const index = matches.length === 1 ? matches[0] : -1;
          const page =
            this.pluginView !== null && index >= 0
              ? (this.pluginPageAt(this.pluginView, this.pluginDocumentEpoch, index)?.id ?? null)
              : null;
          this.publishPluginEvent({
            version: 1,
            kind: "selection.changed",
            revision: this.pluginRevision,
            page,
            selected,
          });
        },
        // The zoom or the screen changed: keep PDF pages as sharp as the ink.
        onStatus: () => this.matchPdfResolution(),
        onPen: (down) => this.penActivity(down),
        onDrawingStart: () => {
          if (["pen", "highlighter", "shape"].includes(this.toolState.tool))
            this.toolbar?.dismissDrawingPopouts();
        },
        onPenPosition: (x, y) => {
          this.pencilTip = { x, y };
        },
        isLocked: () => this.isProtected(),
        returnToPenOnReselect: () => this.settings.returnToPenOnReselect === true,
        returnToPenAfterUse: () => this.settings.returnToPenAfterUse === true,
        straightenHighlighter: () => this.settings.straightHighlighter !== false,
        textDragSize: () => this.settings.textDragSize === true,
        fingerTapUndo: () => this.settings.fingerTapUndo !== false,
        onShortcuts: () => this.toggleShortcuts(),
        onSavedPen: (index) => {
          const pen = savedPensOf(this.settings.savedPens)[index];
          if (pen && !this.isProtected() && this.isToolAvailable("pen"))
            this.toolbar?.applySavedPen(pen, index);
        },
        barrelAction: () => this.settings.barrelButton,
        onToolChange: (tool) => {
          this.toolbar?.setState(this.toolState);
          if (tool === "text" && this.surface) this.plugin.offerTextHint(this.surface);
        },
        isToolAvailable: (tool) => this.isToolAvailable(tool),
        onRulerSettingsChange: (settings) => {
          this.plugin.saveRulerSettings(settings);
        },
        onPageChange: (index) => {
          this.sidebar?.setCurrentPage(index);
          this.scheduleLastPage();
          const page =
            this.pluginView !== null
              ? this.pluginPageAt(this.pluginView, this.pluginDocumentEpoch, index)
              : null;
          this.publishPluginEvent({
            version: 1,
            kind: "page.active",
            revision: this.pluginRevision,
            page: page?.id ?? null,
          });
        },
        onFlaggedWord: (index, strokeIds, at) => this.askAboutWord(index, strokeIds, at),
        onReadingPoint: (index, y) => this.sidebar?.setReadingPoint(index, y),
        onViewportChange: () => this.pluginLayer?.schedule(),
        onAddSection: (index, at, strokeIds) => this.addSection(index, at, strokeIds),
        onLinkStrokes: (index, strokeIds, current, resources) =>
          this.linkInk(index, strokeIds, current, undefined, resources),
        onMakeTask: (index, strokeIds, resources) => this.makeInkTask(index, strokeIds, resources),
        onQuickMath: (index, strokeIds, bounds) =>
          void this.calculateSelectedInk(index, strokeIds, bounds),
        onCopyInkText: (index, strokeIds) => void this.copySelectedInkText(index, strokeIds),
        onStrokeCommitted: (_index, stroke) => this.scheduleCalculationNote(stroke),
        handwritingCleanup: () => this.settings.handwritingCleanup === true,
        onOpenLink: (target) => this.openInkLink(target),
        onTapComment: (index, comment, _anchor, resources) =>
          this.openComment(index, comment, resources),
        onAddComment: (index, at, resources) => this.startComment(index, at, resources),
        onSuggestedLink: (index, strokeIds, target) => this.linkInk(index, strokeIds, null, target),
        onHistoryChange: (canUndo, canRedo) => this.toolbar?.setHistoryState(canUndo, canRedo),
        onAddPageRequested: (afterIndex) => this.addPage(afterIndex, true),
        // Pulled past the last page: a blank page on the last page's paper,
        // then glide onto it, as GoodNotes does.
        onPullAddPage: () => this.addPage(this.doc.pages.length - 1, true),
        onPinchOverview: (snapshot) => this.openOverviewFromPinch(snapshot),
        onTextEditing: (style) => this.updatePluginTextTarget(style),
        onTextAnchor: (rect) => this.toolbar?.setTextAnchor(rect),
        // A copied picture also goes to the system clipboard, for other apps;
        // one pasted from there comes in as any other picture does.
        onCopyImage: (image) => copyPictureToSystemClipboard(this.app, image),
        onPasteImage: (file, at) => void this.pastePictureFile(file, at),
      },
    );
    this.surface.setBackdropPainter(this.backdrops);
    const rulerSettings = parseRulerSettings(this.settings.ruler);
    this.surface.setRulerSettings(rulerSettings);
    this.writingControls = new WritingControls(
      root,
      this.surface.surfaceEl,
      this.settings.showScrollControls !== false,
      {
        lockTouch: (locked) => this.surface?.setTouchNavigationLocked(locked),
        scroll: (direction) => this.surface?.scrollWithArrows(direction),
        fitPage: () => this.surface?.fitCurrentPage(),
        changed: (fitSheet) => {
          this.toolbar?.setActionActive("no-touch", this.writingControls?.scrollLocked === true);
          this.toolbar?.setActionActive(
            "fullscreen",
            this.writingControls?.distractionFree === true,
          );
          this.companion?.refresh();
          this.relayout();
          if (fitSheet && this.writingControls?.distractionFree) this.surface?.fitCurrentPage();
        },
      },
      this.toolbar.fullscreenControlHost,
    );
    this.writingControls.setScrollDirection(scrollDirectionOf(this.doc));
    this.companion = new FloatingPenMenu(this.surface.surfaceEl, this.settings.companionActions, {
      isActive: (action) =>
        action === "distraction-free"
          ? this.writingControls?.distractionFree
          : action === "prevent-scrolling"
            ? this.writingControls?.scrollLocked
            : undefined,
      run: (action) => this.runCompanionAction(action),
      palette: (slot) => this.companionPalette(slot),
      hideAfterSelection: () => this.settings.hideCompanionAfterSelection === true,
      activeColor: () => this.toolState.color,
      dragColor: (pointerId, clientX, clientY, done) =>
        this.surface?.dragColorFromPage(pointerId, clientX, clientY, (color) => {
          if (color) this.toolbar?.applyPickedColor(color);
          done();
        }),
      onOpenChange: (open) => this.toolbar?.setPenMenuActive(open),
    });
    this.surface.toastChrome = () => this.toolbar?.chromeSpans() ?? [];
    this.surface.setNotebookTitle(this.notebookTitle());
    this.setPenCursor(this.settings.penCursor);
    this.surface.setInkPressure(this.settings.pressureWidth);
    this.pdfText?.destroy();
    this.pdfText = new PdfTextCache(this.app);
    // A finger tap on a PDF link that waited for the page to be read.
    this.pdfText.onReady = (path, page) => this.surface?.pdfTextReady(path, page);
    this.surface.setTextSource(this.pdfText);
    // Audio (0.5). Strokes are stamped on the recorder's clock, so ink and
    // audio share one timeline even if the wall clock jumps mid-recording.
    const audio = new NoteAudio({
      app: this.app,
      plugin: this.plugin,
      file: () => this.file,
      surface: () => this.surface,
      toolbar: () => this.toolbar,
      isLocked: () => this.guard.locked,
    });
    this.audio = audio;
    // The recordings live in the page sidebar's Audio tab, as in GoodNotes.
    audio.attachPanel(this.sidebar.audioEl);
    this.surface.setClock(() => audio.now());
    this.registerDomEvent(document, "visibilitychange", () => {
      const hidden = document.visibilityState === "hidden";
      // A page read while the app is away is not blamed if iPadOS ends it.
      this.plugin.readingGuard.setHidden(hidden);
      if (!hidden) return;
      this.audio?.onHidden();
      // iPadOS may end the app from the background: keep the page now, and
      // a save the pen put off or one still in the background, made here
      // on the main thread, as it may not get another chance.
      this.recordLastPage();
      if (this.writeHold.savePending || this.saver.busy) void this.saveNow(false, true);
    });
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => this.lastPageFileMoved(oldPath, file.path)),
    );
    this.registerEvent(
      this.app.vault.on("delete", (file) => this.lastPageFileMoved(file.path, null)),
    );
    // Only what shows the page that landed is redrawn (FineNotes#1).
    this.pdfCache.onReady = (path, page, area) => {
      this.surface?.pdfPageReady(path, page, area);
      if (!area?.region) this.sidebar?.invalidatePdfPage(path, page);
      // My templates' previews in an open template picker.
      if (!area?.region) for (const browser of this.templateBrowsers) browser.paperReady(path);
    };
    this.backdrops.setDeviceScale(this.surface.deviceScale);
    this.surface.setImagePainter(this.images);
    // A decoded picture repaints only the tiles and thumbnails that show it.
    this.images.onReady = (path) => {
      this.surface?.imageReady(path);
      this.sidebar?.invalidateImage(path);
    };
    // A picture's file changing under a placed image (synced in, replaced,
    // deleted, renamed away) makes it decode afresh, or show as missing.
    const imageFileChanged = (path: string): void => {
      if (!isImagePath(path) || !this.images?.forget(path)) return;
      this.surface?.imageReady(path);
      this.sidebar?.invalidateImage(path);
    };
    this.registerEvent(this.app.vault.on("create", (file) => imageFileChanged(file.path)));
    this.registerEvent(this.app.vault.on("modify", (file) => imageFileChanged(file.path)));
    this.registerEvent(this.app.vault.on("delete", (file) => imageFileChanged(file.path)));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        imageFileChanged(oldPath);
        imageFileChanged(file.path);
      }),
    );
    // Likewise a PDF: one moved back, or synced in, is read again instead
    // of staying "missing".
    const pdfFileChanged = (path: string): void => {
      if (/\.pdf$/i.test(path)) this.pdfText?.forget(path);
      if (!/\.pdf$/i.test(path) || !this.pdfCache?.forget(path)) return;
      this.surface?.repaint();
      this.sidebar?.invalidate();
    };
    this.registerEvent(this.app.vault.on("create", (file) => pdfFileChanged(file.path)));
    this.registerEvent(this.app.vault.on("modify", (file) => pdfFileChanged(file.path)));
    this.registerEvent(this.app.vault.on("delete", (file) => pdfFileChanged(file.path)));
    this.registerEvent(
      this.app.vault.on("rename", (file, oldPath) => {
        pdfFileChanged(oldPath);
        pdfFileChanged(file.path);
      }),
    );

    // The text layer, below the pages. What is typed there becomes the
    // note's body, behind the frontmatter it was loaded with.
    const panel = new TextPanel(root);
    panel.load(this.noteBody);
    panel.field.readOnly = this.guard.locked;
    panel.setOpen(this.textPanelOpen);
    this.registerDomEvent(panel.field, "input", () => {
      this.noteBody = panel.edited();
      this.requestBodySave();
    });
    this.textPanel = panel;

    // A theme change restyles the chrome, and the pages only when their
    // appearance follows Obsidian's theme; the options pill's size follows
    // the theme's metrics.
    this.registerEvent(
      this.app.workspace.on("css-change", () => {
        this.syncPaperTheme();
        this.relayout();
      }),
    );
    // Keyboard shortcuts on the page (undo, delete a selection, and so on).
    this.scope = notebookKeyScope(
      root,
      this.app.scope,
      () => this.app.workspace.getActiveViewOfType(InkView) === this,
      // The page sidebar first: Escape leaves its overview before anything else.
      (event) =>
        this.sidebar?.handleKeyDown(event) || (this.surface?.handleKeyDown(event) ?? false),
    );
    // Paste events go to whatever has focus — often the body, outside this
    // view — so they are heard on the document, and taken only while this
    // is the active view. The surface leaves text fields' pastes alone.
    // Space lets go of the hand wherever the key-up lands, and when the
    // window loses focus, which keeps the key-up from arriving at all.
    this.registerDomEvent(document, "keyup", (e) => this.surface?.handleKeyUp(e));
    this.registerDomEvent(window, "blur", () => this.surface?.setHand(false));
    this.registerDomEvent(document, "paste", (e) => {
      if (this.app.workspace.getActiveViewOfType(InkView) !== this) return;
      this.surface?.handlePaste(e);
    });

    this.registerDomEvent(root, "dragover", (event) => {
      const types = event.dataTransfer?.types ?? [];
      if (
        types.includes("Files") ||
        types.includes("text/plain") ||
        types.includes("text/uri-list")
      )
        event.preventDefault();
    });
    this.registerDomEvent(root, "drop", (event) => void this.handleFileDrop(event));

    // First layout pass: the pill has no measured size until the view is in
    // the document, so its restored position can only be applied after a frame.
    window.requestAnimationFrame(() => this.toolbar?.applyPosition());

    // The file may have loaded before the DOM was built (or not yet at all):
    // either way the chrome follows whatever document is here now.
    this.syncSingle();
    audio.syncChrome();
    this.matchPdfResolution();
  }

  // --- Note settings ----------------------------------------------------------

  // --- Save as template ---------------------------------------------------------

  /** "Save notebook as template": the notebook and its pictures as one `.finetemplate` file. */
  saveAsTemplate(): void {
    const note = this.file;
    if (!note || !this.surface) return;
    new SaveTemplateModal(this.app, { name: stripInkSuffix(note.basename) }, (details) => {
      void this.writeTemplate(details);
    }).open();
  }

  private async writeTemplate(details: TemplateDetails): Promise<void> {
    const doc = this.surface?.document;
    if (!doc) return;
    const progress = new Notice("FolioWorks: saving the template…", 0);
    try {
      const paths = new Set<string>();
      for (const page of doc.pages) {
        for (const image of page.images) paths.add(image.path);
        if (page.backdrop.kind === "pdf") paths.add(page.backdrop.path);
      }
      const files = new Map<string, Uint8Array>();
      for (const path of paths) {
        const file = this.app.vault.getFileByPath(path);
        if (file) files.set(path, new Uint8Array(await this.app.vault.readBinary(file)));
      }
      const preview = await this.templatePreview(doc.pages[0]);
      const { bytes, missing } = buildTemplatePackage({
        doc,
        ...details,
        files,
        ...(preview ? { preview } : {}),
      });
      const folder = normalizeFolder(this.settings.templateFolder) || "FineNotesX templates";
      if (!this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
      const taken = new Set(
        this.app.vault.getFolderByPath(folder)?.children.map((child) => child.name) ?? [],
      );
      const safe = details.name.replace(/[^\w .()-]+/g, " ").trim() || "Template";
      const name = uniqueFileName(safe, `.${TEMPLATE_EXTENSION}`, taken);
      // A buffer of its own: the vault takes an ArrayBuffer, not a view on one.
      const buffer = new Uint8Array(bytes).buffer;
      const file = await this.app.vault.createBinary(normalizePath(`${folder}/${name}`), buffer);
      const left = missing.length ? ` ${missing.length} missing picture(s) were left out.` : "";
      new Notice(`FolioWorks: saved the template as ${file.path}.${left}`, 8000);
    } catch (error) {
      new Notice(`FolioWorks: couldn't save the template — ${errorMessage(error)}`, 8000);
    } finally {
      progress.hide();
    }
  }

  /** The template's first page as a PNG for galleries, drawn as an export draws it. */
  private async templatePreview(page: Page | undefined): Promise<Uint8Array | undefined> {
    if (!page) return undefined;
    const canvas = createEl("canvas");
    try {
      await paintPagePreview(canvas, page, this.previewSources(), 480, 1, "export");
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
      return blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
    } catch {
      return undefined;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  /** Where this note saves new files of `kind`; `undefined` = Obsidian's default. */
  private attachmentFolder(kind: AttachmentKind): string | undefined {
    return resolveAttachmentFolder(this.doc, kind, attachmentDefaults(this.settings));
  }

  /** The toolbar's gear: this notebook's own settings. */
  openNoteSettings(): void {
    const apply = (command: Command): void => {
      // Allowed in a read-only notebook: these are its settings, read-only included.
      if (!this.surface || this.isDamaged()) return;
      // Through the surface's stack, so it saves with the note and undoes.
      this.surface.applyCommand(command);
    };
    new NoteSettingsModal(this.app, {
      single: this.isSinglePage,
      scrollDirection: () => scrollDirectionOf(this.doc),
      setScrollDirection: (direction) => apply(new SetScrollDirection(direction)),
      openPluginSettings: () => this.plugin.openSettingsTab(),
      update: this.plugin.updates.available,
      furniture: () => this.readPluginFurniture(),
      setFurniture: (furniture) => this.setPluginFurniture(furniture ?? {}),
      furnitureControls: () => this.plugin.pluginFurniture.forView(this.pluginView),
      readOnly: () => isReadOnly(this.surface?.document ?? this.doc),
      setReadOnly: (on) => apply(new SetReadOnly(on)),
      info: () => this.notebookInfo(),
      rename: (name) => this.renameNotebook(name),
      // The first page as the sidebar shows it: the cover with its title.
      paintCover: async (canvas, cssWidth) => {
        const doc = this.surface?.document ?? this.doc;
        const page = doc.pages[0];
        if (!page || !coverColorOfDocument(doc)) return false;
        await paintPagePreview(
          canvas,
          page,
          this.previewSources(),
          cssWidth,
          window.devicePixelRatio || 1,
        );
        return true;
      },
    }).open();
  }

  readPluginFurniture(): { header?: string; numbers?: "center" | "right" } {
    return { ...this.doc.furniture };
  }

  setPluginFurniture(furniture: { header?: string; numbers?: "center" | "right" }): boolean {
    if (!this.surface || this.isDamaged()) return false;
    this.surface.applyCommand(new SetFurniture(furniture));
    this.sidebar?.setDocument(this.doc);
    return true;
  }

  /** What the gear's Notebook section shows. */
  private notebookInfo(): NotebookInfo {
    const file = this.file;
    const doc = this.surface?.document ?? this.doc;
    return {
      name: file ? notebookName(file.path) : "",
      pages: doc.pages.length,
      bytes: file?.stat.size ?? 0,
      created: file?.stat.ctime ?? 0,
      modified: file?.stat.mtime ?? 0,
      folder: file?.parent?.path === "/" ? "" : (file?.parent?.path ?? ""),
      cover: coverColorOfDocument(doc),
    };
  }

  /**
   * Rename the notebook from its settings: its own folder when it has one
   * (the notebook follows, main.ts `keepFolderNotebookPaired`), else its file.
   * Through `renameFile`, so links to it follow too.
   */
  private async renameNotebook(name: string): Promise<void> {
    const file = this.file;
    const plan = file ? renamePlan(file.path, name) : undefined;
    if (!plan) return;
    const { vault, fileManager } = this.app;
    const from = vault.getAbstractFileByPath(plan.from);
    if (!from) return;
    if (vault.getAbstractFileByPath(plan.to)) {
      new Notice(`FolioWorks: "${plan.to}" already exists. Choose another name.`);
      return;
    }
    try {
      await fileManager.renameFile(from, plan.to);
    } catch (error) {
      new Notice(`FolioWorks: could not rename the notebook — ${errorMessage(error)}`, 8000);
    }
  }

  // --- The Files tab ----------------------------------------------------------------

  /**
   * The page sidebar's rows for one kind of file. Pictures, PDFs and
   * recording transcripts are read from the notebook (no folder is scanned);
   * chats and exports from their folders. Asked only when the tab shows them.
   */
  private async listNotebookFiles(kind: FileKind): Promise<FileRow[]> {
    const note = this.file;
    if (!note) return [];
    const doc = this.surface?.document ?? this.doc;
    const { vault } = this.app;
    const exists = (row: FileRow) => vault.getFileByPath(row.path) !== null;
    switch (kind) {
      case "images":
        return notebookImages(doc);
      case "transcripts": {
        const sidecars = [transcriptSidecarPath(note.path), folderNotebookSidecarPath(note.path)]
          .filter((path): path is string => path !== null)
          .map((path) => ({ path, detail: "Handwriting, from the transcript server" }));
        return [...recordingTranscripts(doc), ...sidecars].filter(exists);
      }
      case "chats": {
        const chats = await listChats(this.app, note.path, this.chatsFolder());
        return chats.map((chat) => ({ path: chat.path, detail: chat.title }));
      }
      case "exports": {
        const set = this.attachmentFolder("exports");
        const dir = set === undefined ? note.parent : vault.getFolderByPath(set);
        // Without a folder of their own, exports sit beside the note among
        // other PDFs: keep the ones named after the notebook.
        const title = stripInkSuffix(note.basename).toLowerCase();
        const files = (dir?.children ?? []).filter(
          (child): child is TFile =>
            child instanceof TFile &&
            (set !== undefined || child.name.toLowerCase().startsWith(title)),
        );
        return folderRows(
          files.map((file) => ({
            path: file.path,
            extension: file.extension,
            mtime: file.stat.mtime,
          })),
          ["pdf"],
          (mtime) => new Date(mtime).toLocaleDateString(),
        );
      }
      default:
        return [];
    }
  }

  /** A tapped file row: a picture or PDF turns to its page; anything else opens in a new tab. */
  private openNotebookFile(kind: FileKind, row: FileRow): void {
    if (kind === "images" && row.page !== undefined) {
      this.surface?.goToPage(row.page, true);
      return;
    }
    const file = this.app.vault.getFileByPath(row.path);
    if (!file) {
      new Notice(`FolioWorks: ${row.path} is not in the vault any more.`);
      return;
    }
    void this.app.workspace.getLeaf("tab").openFile(file);
  }

  // --- Search and links to a page -----------------------------------------------

  searchRevision(): number | null {
    return this.file && this.surface ? this.pluginRevision : null;
  }

  openSearchDialog(options: SearchDialog, closed: () => void): Disposable {
    const modal = new NotebookSearchModal(this.app, options, closed);
    modal.open();
    return { dispose: () => modal.close() };
  }

  /**
   * Turn to page `index` and light up what `query` found there (2.5): the
   * handwritten words, from this device's reading of the page (read now if
   * the one kept is out of date) lined up with the page's transcript, and
   * the text boxes. Without on-device
   * reading only the text boxes light up.
   */
  async showSearchHits(
    index: number,
    query: string,
    current: () => boolean = () => true,
  ): Promise<void> {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page || !current()) return;
    surface.setSearchHits(null);
    surface.goToPage(index, true);
    let lines: ReadLine[] = [];
    const hash = pageContentHash(page);
    const kept = this.pageReadings.get(page.id);
    if (kept && kept.hash === hash) lines = kept.readLines;
    else if (this.settings.handwritingOnDevice !== false && page.strokes.length > 0) {
      try {
        const reading = await this.plugin.handwriting.readPage(page.strokes, true);
        if (!current() || this.surface !== surface || !surface.document.pages.includes(page))
          return;
        lines = this.keepReading(page, hash, reading).readLines;
      } catch {
        // No model, or the page could not be read: the text boxes still light up.
      }
    }
    // The page's transcript finds the words this device misread (2.5.2).
    const transcript = (await this.notebookTextIndex())[index]?.sources
      .filter((source) => source.kind === "handwriting")
      .map((source) => source.text)
      .join("\n");
    if (!current() || this.surface !== surface || !surface.document.pages.includes(page)) return;
    const words = lineHits(query, lines, (ids) => inkBounds(page, ids), transcript);
    const { boxes } = pageHits(query, [], page.textBoxes);
    surface.setSearchHits(page.id, words, boxes);
  }

  /**
   * A link with a page in it — `[[Note#Page 3]]`, `#page=3` — opens the
   * notebook at that page. Obsidian hands the link's subpath over here,
   * sometimes before the file's pages have loaded, so it waits for them.
   */
  override setEphemeralState(state: unknown): void {
    super.setEphemeralState(state);
    const { subpath, pageIndex, match } = (state ?? {}) as {
      subpath?: unknown;
      pageIndex?: unknown;
      match?: { content?: unknown; matches?: unknown };
    };
    // A result of Obsidian's own search: its page, with the words lit up (2.5).
    const found =
      typeof match?.content === "string" && Array.isArray(match.matches)
        ? searchMatchTarget(match.content, match.matches as Array<[number, number]>)
        : null;
    if (found) {
      this.pendingSearch = found;
      this.pendingPageIndex = found.pageIndex;
    } else if (typeof subpath === "string" && subpath) this.pendingSubpath = subpath;
    else if (typeof pageIndex === "number" && Number.isInteger(pageIndex) && pageIndex >= 0) {
      // Back or Forward: the page this note was on then (see getEphemeralState).
      this.pendingPageIndex = pageIndex;
    } else return;
    if (this.loadedPath !== null && this.loadedPath === this.file?.path) this.applyPendingPage();
  }

  /** What Back and Forward come back to: the page being read. */
  override getEphemeralState(): Record<string, unknown> {
    const state = super.getEphemeralState();
    const index = this.surface?.currentPage;
    return index === undefined ? state : { ...state, pageIndex: index };
  }

  /**
   * Put the loaded notebook on its page, once the surface has a size to
   * scroll in: the page a link asked for (`#Page 3`), the page Back returns
   * to, or — the file opened anew here — the page it was left on, at fit
   * zoom, as GoodNotes reopens a notebook (research/goodnotes-smoothness §1).
   */
  private applyPendingPage(attempt = 0): void {
    const surface = this.surface;
    const path = this.loadedPath;
    if (!surface || path === null) return;
    const fresh = path !== this.restoredPath;
    const subpath = this.pendingSubpath;
    const back = this.pendingPageIndex;
    if (!fresh && subpath === null && back === null) return;
    if (surface.surfaceEl.clientHeight === 0 && attempt < 20) {
      // Not laid out yet (a new tab): goToPage would scroll by a scale of nothing.
      window.setTimeout(() => this.applyPendingPage(attempt + 1), 50);
      return;
    }
    this.pendingSubpath = null;
    this.pendingPageIndex = null;
    const pages = surface.document.pages;
    let index: number | null = null;
    if (subpath !== null) index = pageFromSubpath(subpath, pages.length);
    else if (back !== null) index = back < pages.length ? back : null;
    if (fresh) {
      // From now on the page being read is worth remembering for this file.
      this.restoredPath = path;
      // A notebook opened anew starts at fit zoom, whatever this leaf showed before.
      surface.resetView();
      index ??= lastPageIndex(this.loadLastPages(), path, pages);
    }
    if (index !== null) surface.goToPage(index);
    const search = this.pendingSearch;
    this.pendingSearch = null;
    if (search && search.pageIndex === index) void this.showSearchHits(index, search.query);
  }

  // --- Where each notebook was left ---------------------------------------------

  private static readonly LAST_PAGES_KEY = "goodobsidian:last-pages";

  /** This device's map of where each notebook was left (vault-scoped local storage). */
  private loadLastPages(): LastPages {
    const raw: unknown = this.app.loadLocalStorage(InkView.LAST_PAGES_KEY);
    if (typeof raw !== "string") return parseLastPages(null);
    try {
      return parseLastPages(JSON.parse(raw));
    } catch {
      return parseLastPages(null);
    }
  }

  private saveLastPages(map: LastPages): void {
    this.app.saveLocalStorage(InkView.LAST_PAGES_KEY, JSON.stringify(map));
  }

  /** The page being read changed: remember it, once the reader settles. */
  private scheduleLastPage(): void {
    window.clearTimeout(this.lastPageTimer);
    this.lastPageTimer = window.setTimeout(() => this.recordLastPage(), LAST_PAGE_DEBOUNCE_MS);
  }

  /**
   * Remember the page being read now. Only once this file has been put on
   * its remembered page: until then the surface reports page 1 of a fresh
   * layout, which must not overwrite where it was left.
   */
  private recordLastPage(): void {
    window.clearTimeout(this.lastPageTimer);
    this.lastPageTimer = 0;
    const path = this.loadedPath;
    const surface = this.surface;
    if (!path || !surface || path !== this.restoredPath || path !== this.file?.path) return;
    const index = surface.currentPage;
    const page = surface.document.pages[index];
    if (!page) return;
    this.saveLastPages(rememberPage(this.loadLastPages(), path, page.id, index, Date.now()));
  }

  /** A note was renamed or deleted: its remembered page follows it, or goes. */
  private lastPageFileMoved(from: string, to: string | null): void {
    const map = this.loadLastPages();
    const next = to === null ? forgetInLastPages(map, from) : renameInLastPages(map, from, to);
    if (next !== map) this.saveLastPages(next);
    if (to !== null && this.loadedPath === from) {
      this.loadedPath = to;
      if (this.restoredPath === from) this.restoredPath = to;
    }
  }

  // --- Export as PDF -----------------------------------------------------------

  registerPdfExporter(current: () => boolean, handler: PdfExportHandler): Disposable {
    const binding = { current, handler, dialogs: new Set<ExportPdfModal>() };
    this.pdfExporter = binding;
    return {
      dispose: () => {
        if (this.pdfExporter !== binding) return;
        this.pdfExporter = null;
        for (const dialog of binding.dialogs) dialog.close();
        binding.dialogs.clear();
      },
    };
  }

  /**
   * The share button: export the notebook, the page being read, or chosen
   * pages as a PDF, then open or share it. Saved in the note's "PDF exports"
   * folder (the gear), created if it is missing, or else next to the note.
   * Read-only on the note, but refused while it is protected: its pages may
   * not be the pages on disk.
   */
  exportPdf(chosen?: readonly number[]): void {
    const note = this.file;
    const binding = this.pdfExporter;
    if (this.isDamaged() || !note || !binding?.current()) return;
    const doc = this.surface?.document ?? this.doc;
    const current = (): boolean =>
      binding.current() &&
      this.pdfExporter === binding &&
      this.file === note &&
      (this.surface?.document ?? this.doc) === doc;
    const requireCurrent = (cancelled: () => boolean): void => {
      if (!current() || cancelled()) throw new DOMException("Export cancelled", "AbortError");
    };
    const total = doc.pages.length;
    if (total === 0) return;
    const exports = this.attachmentFolder("exports");
    const folder = exports ?? note.parent?.path ?? "";
    // Read when needed: the folder may be created, or filled, meanwhile.
    const taken = (): Set<string> => {
      const dir = exports === undefined ? note.parent : this.app.vault.getFolderByPath(exports);
      return new Set((dir?.children ?? []).map((child) => child.name));
    };
    const sources = this.previewSources();
    const dialog = new ExportPdfModal(this.app, {
      noun: this.isSinglePage ? "page" : "notebook",
      pageCount: total,
      current,
      onClosed: () => binding.dialogs.delete(dialog),
      share: (job) => {
        if (current()) binding.handler.share(job);
      },
      openResult: (job) => {
        if (current()) binding.handler.open(job);
      },
      runDialog: async (job) => {
        if (current()) await binding.handler.dialog(job);
      },
      progress: (done, total) => (current() ? binding.handler.progress(done, total) : ""),
      format: (pages) => (current() ? binding.handler.format(pages) : ""),
      summary: (input) =>
        current()
          ? binding.handler.summary(input)
          : { text: "Export is unavailable.", error: true, canExport: false },
      pages: (selection) => (current() ? binding.handler.pages(selection) : []),
      parse: (input, total) =>
        current()
          ? binding.handler.parse(input, total)
          : { ok: false, error: "Export is unavailable." },
      toggle: (selection, index, anchor, extend) =>
        current() ? binding.handler.toggle(selection, index, anchor, extend) : [],
      currentPage: Math.max(0, Math.min(total - 1, this.surface?.currentPage ?? 0)),
      pageSize: (i) => doc.pages[i]?.geometry ?? { width: 0, height: 0 },
      folder: exports ?? null,
      chosen,
      paintPreview: async (canvas, i, cssWidth) => {
        const page = doc.pages[i];
        if (page)
          await paintPagePreview(
            canvas,
            page,
            sources,
            cssWidth,
            window.devicePixelRatio || 1,
            "export",
          );
      },
      fileNameFor: (pages) =>
        uniqueFileName(exportBaseName(note.basename, pages, total), ".pdf", taken()),
      export: async (pages, onProgress, cancelled) => {
        requireCurrent(cancelled);
        let running = true;
        const stopped = (): boolean => !running || !current() || cancelled();
        const requireActive = (): void => {
          if (stopped()) throw new DOMException("Export cancelled", "AbortError");
        };
        const selected = pages.map((i) => doc.pages[i]);
        if (selected.some((page) => !page)) throw new Error("The export pages are unavailable.");
        const hasPdfBackdrop = selected.some((page) => page.backdrop.kind === "pdf");
        const vault = this.app.vault;
        const base = exportBaseName(note.basename, pages, total);
        const destination = (name: string): string =>
          normalizePath(folder ? `${folder}/${name}` : name);
        let started = false;
        let saved: ExportedPdf | null = null;
        const begin = (pdf: boolean): void => {
          requireActive();
          if (started || hasPdfBackdrop !== pdf) throw new Error("The export is unavailable.");
          started = true;
        };
        const stream = async (): Promise<ExportedPdf> => {
          const staging: { file: TFile | null; path: string | null } = { file: null, path: null };
          const ownsPartial = (partial: TFile): boolean =>
            staging.path === partial.path && vault.getFileByPath(partial.path) === partial;
          const requirePartial = (partial: TFile): void => {
            if (!ownsPartial(partial)) throw new Error("The partial PDF was moved or replaced.");
          };
          try {
            await writePagesToPdf(
              selected,
              sources,
              { title: stripInkSuffix(note.basename), onProgress, cancelled: stopped },
              async (chunk) => {
                requireActive();
                const buffer =
                  chunk.byteOffset === 0 &&
                  chunk.byteLength === chunk.buffer.byteLength &&
                  chunk.buffer instanceof ArrayBuffer
                    ? chunk.buffer
                    : chunk.slice().buffer;
                if (staging.file) {
                  requirePartial(staging.file);
                  await vault.appendBinary(staging.file, buffer);
                } else {
                  staging.file = await withNewVaultOutput(
                    vault,
                    destination(`${base} export.partial`),
                    "partial",
                    (path) => {
                      requireActive();
                      staging.path = path;
                      return vault.createBinary(path, buffer);
                    },
                  );
                }
              },
            );
            requireActive();
            const completed = staging.file;
            if (!completed) throw new Error("The PDF file could not be created");
            const path = await withNewVaultOutput(
              vault,
              destination(`${base}.pdf`),
              "pdf",
              async (target) => {
                requireActive();
                requirePartial(completed);
                await vault.rename(completed, target);
                return target;
              },
            );
            staging.path = null;
            if (completed.path !== path || vault.getFileByPath(path) !== completed)
              throw new Error("The exported PDF was moved or replaced.");
            try {
              const buffer = await vault.readBinary(completed);
              return { path, name: path.slice(path.lastIndexOf("/") + 1), bytes: buffer };
            } catch (error) {
              throw new Error(
                `The PDF was saved to ${path}. Sharing could not be prepared (${errorMessage(error)}).`,
              );
            }
          } catch (error) {
            const partial = staging.file;
            if (partial && ownsPartial(partial)) {
              try {
                await this.app.fileManager.trashFile(partial);
              } catch (cleanupError) {
                throw new Error(
                  `${errorMessage(error)} Cleanup also failed (${errorMessage(cleanupError)}).`,
                );
              }
            }
            throw error;
          }
        };
        const compose = async (): Promise<ExportedPdf> => {
          const bytes = await exportPagesToPdf(selected, sources, {
            title: stripInkSuffix(note.basename),
            onProgress,
            cancelled: stopped,
          });
          requireActive();
          const buffer = bytes.buffer.slice(
            bytes.byteOffset,
            bytes.byteOffset + bytes.byteLength,
          ) as ArrayBuffer;
          const file = await withNewVaultOutput(
            vault,
            destination(`${base}.pdf`),
            "pdf",
            (path) => {
              requireActive();
              return vault.createBinary(path, buffer);
            },
          );
          return { path: file.path, name: file.name, bytes: buffer };
        };
        try {
          await binding.handler.run({
            get current() {
              return !stopped();
            },
            hasPdfBackdrop,
            stream: async () => {
              begin(false);
              saved = await stream();
            },
            compose: async () => {
              begin(true);
              saved = await compose();
            },
          });
        } finally {
          running = false;
        }
        requireCurrent(cancelled);
        if (!saved) throw new Error("The export is unavailable.");
        return saved;
      },
      open: (path) => {
        if (!current()) return;
        const file = this.app.vault.getFileByPath(path);
        if (file) void this.app.workspace.getLeaf("tab").openFile(file);
      },
    });
    binding.dialogs.add(dialog);
    dialog.open();
  }

  /** The page in view and its number (1-based), for tools that read its ink. */
  currentPageInk(): { page: Page; number: number } | null {
    const index = this.surface?.currentPage ?? 0;
    const page = this.doc.pages[index];
    return page ? { page, number: index + 1 } : null;
  }

  // --- Single pages -----------------------------------------------------------

  /** Whether the open document is a single page rather than a notebook. */
  /** The notebook as it is now, unsaved changes included. */
  get document(): InkDocument {
    return this.doc;
  }

  get isSinglePage(): boolean {
    return this.doc.single === true;
  }

  /** A handwriting practice file: kept to writing, its pages and paper fixed. */
  get isPractice(): boolean {
    return this.doc.practice !== undefined;
  }

  /**
   * Make the chrome match the document: a single page shows no "Add page"
   * in the toolbar or the page panel. Called whenever the document is
   * replaced or changed, because one leaf can load a single page and then a
   * notebook, and "Convert to notebook" (or its undo) flips it in place.
   */
  private syncSingle(): void {
    const single = this.isSinglePage;
    const practice = this.isPractice;
    this.toolbar?.setAddPageVisible(!single && !practice);
    // A single page takes no more pages, and a protected note takes no edits.
    this.surface?.setPullToAddPage(!single && !practice && !this.guard.locked);
    // The overview needs pages to show, as its ⤢ does.
    this.surface?.setPinchToOverview(!single && !practice);
    this.sidebar?.setSingle(single, practice);
    // A practice file has the pen and the eraser, and nothing else.
    this.toolbar?.setPractice(practice);
    this.surface?.setPractice(practice ? deviceKind() : null);
    if (single || practice) this.toolbar?.closePluginPopover("page-templates/button");
  }

  /** A practice file says no to anything but writing; true when it did. */
  private refusePractice(): boolean {
    if (!this.isPractice) return false;
    new Notice("A practice file is for copying its lines: pen and eraser only.");
    return true;
  }

  /** "Convert to notebook": the single page becomes a notebook that takes more pages. Undoable. */
  convertToNotebook(): void {
    if (!this.surface || this.isProtected() || !this.isSinglePage) return;
    // Through the surface's stack, so Cmd/Ctrl+Z makes it a single page again;
    // its onChange re-syncs the chrome and saves.
    this.surface.applyCommand(new SetSingle(false));
    new Notice("This page is now a notebook: add pages from the toolbar or the page panel.");
  }

  /**
   * Every path that adds a page asks this first. The controls are hidden on
   * a single page, so this only speaks up if something reached one anyway.
   */
  private refuseSinglePage(): boolean {
    if (this.isPractice) {
      new Notice("A practice file keeps its pages as they are.");
      return true;
    }
    if (!this.isSinglePage) return false;
    new Notice("This is a single page. Convert it to a notebook to add pages.");
    return true;
  }

  // --- Pages ----------------------------------------------------------------

  // --- Page sidebar ---------------------------------------------------------

  private toggleSidebar(): void {
    if (!this.sidebar) return;
    // Where the page is now, so it can glide from there to its new place.
    const before = this.surface?.pageClientRect() ?? null;
    // The pages take the left of the page from the Ask sidebar.
    if (!this.sidebar.isOpen) this.chatPanel?.close();
    const open = this.sidebar.toggle(true);
    if (open) this.sidebar.setCurrentPage(this.surface?.currentPage ?? 0);
    this.syncSidebarInset();
    // The surface narrows as the panel opens; its ResizeObserver would catch
    // that a frame late, so lay out now and the page never flashes clipped.
    this.surface?.layout();
    // The panel slides in (or out) while the page glides beside it, both
    // GoodNotes' 200 ms `ease`, instead of everything jumping in one frame.
    if (before) this.surface?.glideFrom(before, PANEL_SLIDE_MS);
  }

  /**
   * A pinch closed well past the fit: every page, in the sidebar's overview.
   * A shut sidebar opens under it, without its slide (the overview covers
   * it), and shuts again when the overview closes.
   */
  private openOverviewFromPinch(snapshot: PageSnapshot | null): void {
    const sidebar = this.sidebar;
    if (!sidebar || sidebar.isOverview) return;
    if (!sidebar.isOpen) {
      this.chatPanel?.close();
      sidebar.setOpen(true);
      sidebar.setCurrentPage(this.surface?.currentPage ?? 0);
      this.syncSidebarInset();
      this.surface?.layout();
      this.sidebarForOverview = true;
    }
    sidebar.setOverview(true, true, snapshot);
  }

  /** The overview closed: shut the sidebar a pinch opened for it. */
  private closeSidebarAfterOverview(): void {
    if (!this.sidebarForOverview) return;
    this.sidebarForOverview = false;
    // After the sidebar's own call returns: closing the sidebar also closes
    // the overview, and calls back here halfway through.
    queueMicrotask(() => {
      if (!this.sidebar?.isOpen || this.sidebar.isOverview) return;
      this.sidebar.setOpen(false);
      this.syncSidebarInset();
      this.surface?.layout();
    });
  }

  /** Keep the floating options pill over the page area, right of the sidebar. */
  private syncSidebarInset(): void {
    const open = this.sidebar?.isOpen ?? false;
    this.toolbar?.setThumbnailsOpen(open, open ? (this.sidebar?.el.offsetWidth ?? 0) : 0);
    if (this.chatPanel?.isOpen) this.toolbar?.setLeftInset(this.chatPanel.el.offsetWidth);
  }

  private sidebarRendering(painter: VaultBackdropRenderer): PageSidebarRenderOptions {
    return {
      painter,
      images: this.images ?? undefined,
      // The thumbnails follow the pages: dark with dark pages.
      paper: this.surface?.paperTheme ?? this.shownPaper(),
      usePressure: this.settings.pressureWidth,
      highlighterAlpha: this.settings.highlighterAlpha,
      notebookTitle: this.notebookTitle(),
      decorations: (page, index) => this.pageDecorations(page, index, "thumbnail"),
    };
  }

  private updateSidebarRendering(): void {
    if (this.thumbBackdrops) {
      this.sidebar?.setRenderOptions(this.sidebarRendering(this.thumbBackdrops));
    }
  }

  /**
   * "Link to…" on lassoed ink: pick a note, a heading or a web address, and
   * link those strokes to it as one undo step; or remove their link.
   */
  private linkInk(
    index: number,
    strokeIds: string[],
    current: string | null,
    suggestion?: string,
    resources?: Resources,
  ): void {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page || this.isProtected()) return;
    const revision = this.pluginRevision;
    const live = (): boolean =>
      !resources?.signal.aborted &&
      this.surface === surface &&
      this.pluginRevision === revision &&
      surface.document.pages.includes(page) &&
      !this.isProtected();
    let read: SelectionText | null = null;
    const picker = this.openScopedDialog(
      resources,
      (closed) =>
        new LinkSuggestModal(this.app, {
          notes: this.linkableNotes(),
          current,
          closed,
          chosenFrom: (query) => {
            if (live() && read) this.recordEdits(page, read.words, query);
          },
          choose: (target) => {
            if (!live()) return;
            const commands = linkStrokes(surface.document, page, strokeIds, target);
            if (commands.length === 0) return;
            surface.applyCommand(
              new CompositeCommand(target === null ? "Remove link" : "Link", commands),
            );
            this.requestSave();
          },
        }),
    );
    if (suggestion) picker.suggest(suggestion);
    else if (current === null) {
      void this.readSelection(page, strokeIds).then((found) => {
        if (!live()) return;
        read = found;
        if (found.text) picker.suggest(found.text, found.fixes);
      });
    }
  }

  /** Ask what selected ink says and make it a checklist item. */
  private makeInkTask(index: number, strokeIds: string[], resources?: Resources): void {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page || this.isProtected()) return;
    const revision = this.pluginRevision;
    const live = (): boolean =>
      !resources?.signal.aborted &&
      this.surface === surface &&
      this.pluginRevision === revision &&
      surface.document.pages.includes(page) &&
      !this.isProtected();
    let read: SelectionText | null = null;
    const modal = this.openScopedDialog(
      resources,
      (closed) =>
        new TaskModal(
          this.app,
          undefined,
          (text) => {
            if (!live()) return;
            if (read) this.recordEdits(page, read.words, text);
            const commands = makeTask(surface.document, page, strokeIds, text);
            if (commands.length === 0) return;
            surface.applyCommand(new CompositeCommand("Task", commands));
            this.requestSave();
          },
          closed,
        ),
    );
    void this.readSelection(page, strokeIds).then((found) => {
      if (!live()) return;
      read = found;
      if (found.text) modal.suggest(found.text, found.fixes);
    });
  }

  /** Read a lassoed equation, evaluate it locally, and write the answer as ordinary ink. */
  private async calculateSelectedInk(
    index: number,
    strokeIds: string[],
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
  ): Promise<void> {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page || this.isProtected()) return;
    const read = await this.readSelection(page, strokeIds);
    if (this.surface !== surface || !surface.document.pages.includes(page) || this.isProtected()) {
      return;
    }
    const expression = read.text
      .trim()
      .replace(/[×·]/g, "*")
      .replace(/÷/g, "/")
      .replace(/−/g, "-")
      .replace(/=\s*$/, "");
    this.writeCalculationResult(surface, page, bounds, expression, read);
  }

  /** Copy handwriting as ordinary text, using the same local reader as links and tasks. */
  private async copySelectedInkText(index: number, strokeIds: string[]): Promise<void> {
    const page = this.surface?.document.pages[index];
    if (!page) return;
    const read = await this.readSelection(page, strokeIds);
    if (!read.text.trim()) {
      new Notice("FolioWorks: that handwriting could not be read.");
      return;
    }
    void writeSystemText(read.text.trim()).then(
      () => new Notice("FolioWorks: handwriting copied as text."),
      () => new Notice("FolioWorks: the clipboard is not available here."),
    );
  }

  /** Debounce a freshly written line; a trailing equals sign turns it into Calculation Notes. */
  private scheduleCalculationNote(stroke: Stroke): void {
    if (stroke.tool !== "pen" || this.settings.handwritingOnDevice === false) return;
    const page = this.surface?.document.pages.find((candidate) =>
      candidate.strokes.some((item) => item.id === stroke.id),
    );
    if (!page) return;
    this.pendingCalculation = { pageId: page.id, strokeId: stroke.id };
    window.clearTimeout(this.calculationTimer);
    this.calculationTimer = window.setTimeout(() => {
      this.calculationTimer = 0;
      void this.calculatePendingLine();
    }, CALCULATION_NOTE_WAIT_MS);
  }

  private async calculatePendingLine(): Promise<void> {
    const pending = this.pendingCalculation;
    this.pendingCalculation = null;
    const surface = this.surface;
    const page = surface?.document.pages.find((candidate) => candidate.id === pending?.pageId);
    const latest = page?.strokes.find((stroke) => stroke.id === pending?.strokeId);
    if (!surface || !page || !latest || this.isProtected()) return;
    const strokes = calculationLineStrokes(page.strokes, latest);
    if (strokes.length < 2) return;
    const ids = strokes.map((stroke) => stroke.id);
    const read = await this.readSelection(page, ids);
    if (this.surface !== surface || !surface.document.pages.includes(page)) return;
    const written = read.text.trim();
    let variables = this.calculationVariables.get(page.id);
    if (!variables) {
      variables = new Map();
      this.calculationVariables.set(page.id, variables);
    }
    const note = calculateNote(written, variables);
    if (note.kind === "assignment") {
      variables.set(note.name, note.expression);
      return;
    }
    if (note.kind !== "answer") return;
    const { expression, answer } = note;
    const signature = `${page.id}:${ids.join(",")}:${expression}`;
    if (!expression || this.calculatedLines.has(signature)) return;
    this.calculatedLines.add(signature);
    const bounds = unionStrokeBounds(strokes);
    if (!bounds) return;
    if (!this.writeCalculationAnswer(surface, page, bounds, expression, answer, read)) {
      this.calculatedLines.delete(signature);
    }
  }

  private writeCalculationResult(
    surface: InkSurface,
    page: Page,
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    expression: string,
    read: SelectionText,
  ): boolean {
    if (!expression) {
      new Notice("FolioWorks: the selected equation could not be read.");
      return false;
    }
    const result = evaluate(expression);
    if (!result.ok) {
      new Notice(`FolioWorks: ${result.error}.`);
      return false;
    }
    const answer = formatValue(result.value, { fractions: true });
    if (!answer) {
      new Notice("FolioWorks: that result cannot be written.");
      return false;
    }
    return this.writeCalculationAnswer(surface, page, bounds, expression, answer, read);
  }

  private writeCalculationAnswer(
    surface: InkSurface,
    page: Page,
    bounds: { minX: number; minY: number; maxX: number; maxY: number },
    expression: string,
    answer: string,
    read: SelectionText,
  ): boolean {
    const preview = inkMath(`= ${answer}`, { x: 0, y: 0 }, this.toolState.color);
    const gap = 18;
    let x = bounds.maxX + gap;
    let y = (bounds.minY + bounds.maxY - preview.height) / 2;
    if (x + preview.width > page.geometry.width - gap) {
      x = Math.max(gap, bounds.minX);
      y = bounds.maxY + gap;
    }
    y = Math.min(Math.max(gap, y), page.geometry.height - preview.height - gap);
    const rendered = inkMath(`= ${answer}`, { x, y }, this.toolState.color);
    const inserted = surface.insertGeneratedInk(page.id, rendered.strokes);
    if (inserted && read.words.length > 0) {
      this.recordEdits(page, read.words, expression);
    }
    return inserted;
  }

  /** The vault's notes for the link picker, most recently changed first. */
  private linkableNotes(): LinkableNote[] {
    const from = this.file?.path ?? "";
    return this.app.vault
      .getMarkdownFiles()
      .filter((file) => file.path !== from)
      .sort((a, b) => b.stat.mtime - a.stat.mtime)
      .map((file) => ({
        path: file.path,
        basename: file.basename,
        linktext: this.app.metadataCache.fileToLinktext(file, from, true),
        headings: (this.app.metadataCache.getFileCache(file)?.headings ?? []).map((h) => h.heading),
      }));
  }

  /**
   * Open where linked ink or a text box's link leads: a page of this
   * notebook by scrolling to it, a note or heading in a new tab, or a web
   * address.
   */
  private openInkLink(target: string): void {
    if (isExternalTarget(target)) {
      window.open(externalUrl(target));
      return;
    }
    const from = this.file?.path ?? "";
    const surface = this.surface;
    if (surface) {
      const index = pageInThisNotebook(
        target,
        surface.document.pages.length,
        (path) => this.app.metadataCache.getFirstLinkpathDest(path, from)?.path === from,
      );
      if (index !== null) {
        surface.goToPage(index, true);
        return;
      }
    }
    void this.app.workspace.openLinkText(target, from, true);
  }

  /**
   * "Add to contents" on a lasso selection: ask for the heading's title and
   * list it in the contents with its page (FineNotes#20).
   */
  private addSection(index: number, at: { x: number; y: number }, strokeIds: string[]): void {
    const surface = this.surface;
    const page = surface?.document.pages[index];
    if (!surface || !page || this.isProtected()) return;
    let read: SelectionText | null = null;
    const modal = new ContentsTitleModal(
      this.app,
      index,
      undefined,
      (title) => {
        // By identity: the page may move or go while the dialog is open.
        if (this.isProtected() || this.surface !== surface) return;
        if (!surface.document.pages.includes(page)) return;
        const id = nextSectionId(surface.document);
        surface.applyCommand(new SetSection(page, id, { x: at.x, y: at.y, title }));
        this.requestSave();
        if (read) this.recordEdits(page, read.words, title);
      },
      true,
    );
    modal.open();
    // The heading's ink, read on this device, fills the title once it is read.
    void this.readSelection(page, strokeIds).then((found) => {
      read = found;
      if (found.text) modal.suggest(found.text, found.fixes);
    });
  }

  /**
   * What lassoed ink says, read on this device; "" when on-device reading is
   * off, there is no ink, or it cannot be read. Never throws: a suggestion
   * that does not come is no error.
   *
   * When the selection is whole words of the page's latest reading (at the
   * page's content now), their text is used: read alone, a word loses the
   * line around it. Those words are then checked against the word list.
   */
  registerSelectionReader(
    active: () => boolean,
    read: (selection: SemanticSelection) => Promise<SemanticReading | undefined>,
    record: (edits: SemanticEdits) => void,
  ): Disposable {
    const registration = { active, read, record };
    this.selectionReader = registration;
    return {
      dispose: () => {
        if (this.selectionReader === registration) this.selectionReader = null;
      },
    };
  }

  private async readSelection(page: Page, strokeIds: readonly string[]): Promise<SelectionText> {
    const none: SelectionText = { text: "", fixes: [], words: [] };
    const reader = this.selectionReader;
    const surface = this.surface;
    const file = this.file;
    const doc = this.doc;
    if (!reader || !surface || !file || !doc || !reader.active()) return none;
    const hash = pageContentHash(page);
    const activePage = surface.currentPage;
    const current = (): boolean =>
      reader.active() &&
      this.selectionReader === reader &&
      this.surface === surface &&
      surface.currentPage === activePage &&
      this.settings.handwritingOnDevice !== false &&
      this.file === file &&
      this.doc === doc &&
      doc.pages.includes(page) &&
      pageContentHash(page) === hash;
    const selection: SemanticSelection = {
      get current() {
        return current();
      },
      enabled: this.settings.handwritingOnDevice !== false && strokeIds.length > 0,
      cached: () => {
        if (!current()) return null;
        const entry = this.pageReadings.get(page.id);
        if (!entry || entry.hash !== hash) return null;
        const words = selectionWords(entry.words, entry.read, strokeIds);
        if (!words) return null;
        const text = words.map((w) => w.text).join(" ");
        return { text, words, spelling: this.prepareSemanticSpelling(page, entry, words, current) };
      },
      read: async () => {
        if (!current()) return "";
        const ids = new Set(strokeIds);
        const strokes = page.strokes.filter((stroke) => ids.has(stroke.id));
        return strokes.length ? this.plugin.handwriting.readInk(strokes) : "";
      },
    };
    return (await reader.read(selection)) ?? none;
  }

  /**
   * "Did you mean …?" for the words of a lassoed selection that would be
   * underlined, from the list words their kept frames fit (lexicon.ts):
   * only below `SUGGEST_MARGIN`, cased like the word as read. When the
   * worker no longer keeps the page, it is read once more to keep it.
   */
  private prepareSemanticSpelling(
    page: Page,
    entry: PageWords,
    words: readonly ReadWord[],
    current: () => boolean,
  ): SemanticSpelling | null {
    const file = this.file;
    const lexicon = this.plugin.wordCheck.lexicon();
    if (!file || !lexicon || !current()) return null;
    return {
      get current() {
        return current();
      },
      threshold: SUGGEST_MARGIN,
      flagged: async () =>
        (await this.plugin.wordCheck.flags(file.path, page.id, words)).filter((word) => word.at),
      cached: (word) => {
        const checked = this.checkedWords.get(page.id);
        return checked?.hash === entry.hash
          ? checked.suggestions?.get(strokeKey(word.strokeIds))
          : undefined;
      },
      suggest: async (missing) => {
        const items = missing.map((word) => {
          const at = word.at as NonNullable<ReadWord["at"]>;
          return { line: at.line, text: entry.lines[at.line], start: at.start, end: at.end };
        });
        return entry.id === undefined
          ? null
          : this.plugin.handwriting.suggest(entry.id, items, lexicon);
      },
      retry: async () => {
        if (!current() || this.deviceBusy) return null;
        this.deviceBusy = true;
        let reading: PageReading;
        try {
          reading = await this.plugin.handwriting.readPage(page.strokes, true);
        } finally {
          this.deviceBusy = false;
        }
        if (!current() || pageContentHash(page) !== entry.hash) return null;
        const again = this.keepReading(page, entry.hash, reading);
        const keys = new Set(words.map((word) => strokeKey(word.strokeIds)));
        const same = again.words.filter((word) => keys.has(strokeKey(word.strokeIds)));
        return this.prepareSemanticSpelling(page, again, same, current);
      },
      fix: (word, suggestion) => {
        const { cs, ce } = wordCore({ text: word.text, start: 0, end: word.text.length });
        const core = word.text.slice(cs, ce);
        const offered = [...new Set(suggestion.words.map((item) => matchCase(core, item)))];
        return { token: word.text, words: offered.map((item) => replaceCore(word.text, item)) };
      },
    };
  }

  /**
   * The field a lassoed selection filled was confirmed: each read word it
   * corrects (`editedWords`) is recorded as a misread of that word's ink.
   */
  private recordEdits(page: Page, words: readonly ReadWord[], final: string): void {
    const file = this.file;
    const reader = this.selectionReader;
    const doc = this.doc;
    if (!file || !reader || !doc || words.length === 0) return;
    const edits = editedWords(words, final);
    const current = (): boolean =>
      reader.active() &&
      this.selectionReader === reader &&
      this.file === file &&
      this.doc === doc &&
      doc.pages.includes(page);
    reader.record({
      get current() {
        return current();
      },
      count: edits.length,
      record: (index) => {
        if (!current()) return;
        const edit = edits[index];
        if (!edit) return;
        const ids = new Set(edit.word.strokeIds);
        const strokes = page.strokes.filter((stroke) => ids.has(stroke.id));
        void this.plugin.wordCheck.record(
          { note: file.path, pageId: page.id, word: edit.word, strokes },
          "misread",
          edit.text,
        );
      },
    });
  }

  /**
   * One entry of a thumbnail's "…" menu. Each is a single undoable command on
   * the surface's stack, like every other edit.
   */
  private pageAction(action: PageAction, index: number): void {
    if (this.isProtected()) return;
    const surface = this.surface;
    if (!surface) return;
    const doc = surface.document;
    const page = doc.pages[index];
    if (!page) return;
    switch (action) {
      case "convert-to-notebook":
        this.convertToNotebook();
        return;
    }
    this.requestSave();
  }

  /** Sidebar and overview drops use the page-order plugin, or its host fallback. */
  private movePages(indexes: readonly number[], gap: number): void {
    if (this.plugin.pluginPageSelection.run("move-gap", this.pluginView, indexes, gap)) return;
    const surface = this.surface;
    if (!surface || this.isProtected() || this.isSinglePage || this.isPractice) return;
    const pages = this.pagesAt(indexes);
    if (
      pages.length !== indexes.length ||
      pages.length === 0 ||
      new Set(pages).size !== pages.length ||
      !Number.isInteger(gap) ||
      gap < 0 ||
      gap > surface.document.pages.length ||
      isNoOpBlockMove(surface.document.pages.length, indexes, gap)
    )
      return;
    surface.applyCommand(new MovePages(pages, gap));
    this.sidebar?.flush();
    this.requestSave();
  }

  /** The pages at `indexes`, by identity, for commands that must outlive a reorder. */
  private pagesAt(indexes: readonly number[]): Page[] {
    const pages = this.surface?.document.pages ?? [];
    return indexes.map((i) => pages[i]).filter((page): page is Page => page !== undefined);
  }

  /** Ask where the pages at `indexes` should go: another notebook (FineNotes#33). */
  private chooseNotebookFor(
    indexes: readonly number[],
    onClose?: () => void,
  ): MovePagesModal | null {
    const surface = this.surface;
    const file = this.file;
    if (!surface || !file || this.isDamaged()) return null;
    const pages = this.pagesAt(indexes);
    if (pages.length === 0) return null;
    const revision = this.pluginRevision;
    const epoch = this.pluginDocumentEpoch;
    let copyOnly: string | null = null;
    if (isReadOnly(surface.document)) {
      copyOnly = "This notebook is read-only, so its pages can be copied but not moved.";
    } else if (pages.length >= surface.document.pages.length) {
      copyOnly = "These are all the pages here, so they can be copied but not moved.";
    }
    const modal = new MovePagesModal(this.app, {
      count: pages.length,
      targets: this.plugin.transferTargets(),
      recent: this.plugin.recentTransferTargets(),
      exclude: file.path,
      copyOnly,
      onChoose: (choice) => {
        if (
          this.surface !== surface ||
          this.pluginDocumentEpoch !== epoch ||
          this.pluginRevision !== revision
        ) {
          new Notice("FolioWorks: the selected pages changed. Choose them again.");
          return;
        }
        void this.sendPages(surface, pages, choice);
      },
      onClose,
    });
    modal.open();
    return modal;
  }

  /**
   * Copy `pages` into the notebook chosen, then (unless it is a copy) take
   * them out of this one as one undoable step. The copy is made first, so a
   * failure never costs a page. The notice's Undo takes both back.
   */
  private async sendPages(
    surface: InkSurface,
    pages: readonly Page[],
    { destination, copy }: MoveChoice,
  ): Promise<void> {
    if (this.surface !== surface) return;
    const revision = this.pluginRevision;
    const epoch = this.pluginDocumentEpoch;
    const here = pages.filter((page) => surface.document.pages.includes(page));
    if (here.length === 0) return;
    const receipt: TransferReceipt | string =
      destination.kind === "new"
        ? await this.plugin.sendPagesToNewNotebook(destination.title, here)
        : await this.plugin.sendPages(destination.target.path, here);
    if (typeof receipt === "string") {
      new Notice(`FolioWorks: ${receipt}`, 8000);
      return;
    }
    if (
      this.surface !== surface ||
      this.pluginDocumentEpoch !== epoch ||
      this.pluginRevision !== revision
    ) {
      try {
        await receipt.undo();
      } catch (error) {
        new Notice(
          `FolioWorks: the source changed; the destination copy could not be rolled back — ${errorMessage(error)}`,
          8000,
        );
      }
      new Notice("FolioWorks: the source changed during transfer. Choose the pages again.");
      return;
    }
    this.plugin.rememberTransferTarget(receipt.path);
    let removal: RemovePages | null = null;
    if (
      !copy &&
      this.surface === surface &&
      !isReadOnly(surface.document) &&
      here.length < surface.document.pages.length
    ) {
      removal = new RemovePages(here);
      surface.applyCommand(removal);
      this.sidebar?.flush();
      this.requestSave();
    }
    const moved = removal;
    const message = transferNotice(here.length, receipt.title, moved === null);
    const notice = new Notice(
      createFragment((fragment) => {
        fragment.createSpan({ text: message });
        const undo = fragment.createEl("button", {
          cls: "finenotes-x-notice-action clickable-icon",
          text: "Undo",
        });
        undo.addEventListener("click", () => {
          notice.hide();
          void this.undoTransfer(surface, moved, receipt);
        });
      }),
      10000,
    );
  }

  /** Put the pages back here (if they were moved) and take them out of where they went. */
  private async undoTransfer(
    surface: InkSurface,
    removal: RemovePages | null,
    receipt: TransferReceipt,
  ): Promise<void> {
    if (removal) {
      // Here first: the copy over there is the only other copy of these pages.
      if (this.surface !== surface || !surface.isLatest(removal)) {
        new Notice(
          `FolioWorks: this notebook changed since, so the pages stay in ${receipt.title} as well. Delete them there if you do not want them.`,
          10000,
        );
        return;
      }
      surface.undo();
      this.sidebar?.flush();
      this.requestSave();
    }
    try {
      await receipt.undo();
    } catch (error) {
      new Notice(
        `FolioWorks: could not take the pages out of ${receipt.title} — ${errorMessage(error)}`,
        8000,
      );
    }
  }

  /**
   * Pages arriving from another notebook (FineNotes#33): added at the end as
   * one undoable step. Returns how to take them out again, or why they cannot
   * come.
   */
  receivePages(pages: readonly Page[]): { undo: () => Promise<void> } | string {
    const surface = this.surface;
    if (!surface) return "that notebook is not ready yet.";
    if (this.isDamaged()) return "that notebook could not be loaded safely.";
    const refusal = transferRefusal(surface.document);
    if (refusal) return refusal;
    const command = new ReceivePages(pages);
    surface.applyCommand(command);
    this.sidebar?.flush();
    this.requestSave();
    return {
      undo: () => {
        if (this.surface === surface) {
          surface.applyCommand(new RemovePages(command.added));
          this.sidebar?.flush();
          this.requestSave();
        }
        return Promise.resolve();
      },
    };
  }

  /** An action from the overview's selection bar, on the pages at `indexes`. */
  private selectionAction(action: SelectionAction, indexes: readonly number[]): void {
    if (action === "export") {
      this.exportPdf(indexes);
      return;
    }
    if (this.plugin.pluginPageSelection.run(action, this.pluginView, indexes)) return;
    if (action === "move-to") {
      this.chooseNotebookFor(indexes);
      return;
    }
    const surface = this.surface;
    if (!surface || this.isProtected()) return;
    const pages = this.pagesAt(indexes);
    if (
      pages.length !== indexes.length ||
      pages.length === 0 ||
      new Set(pages).size !== pages.length
    )
      return;
    switch (action) {
      case "move-start":
        this.movePages(indexes, 0);
        return;
      case "move-end":
        this.movePages(indexes, surface.document.pages.length);
        return;
      case "duplicate":
        if (this.refuseSinglePage()) return;
        surface.applyCommand(new DuplicatePages(pages));
        break;
      case "bookmark": {
        const on = !pages.every((page) => page.bookmarked === true);
        surface.applyCommand(
          new CompositeCommand(
            on ? "Bookmark pages" : "Remove bookmarks",
            pages.map((page) => new SetPageBookmark(page, on)),
          ),
        );
        break;
      }
      case "delete": {
        const count = pages.length;
        if (count >= surface.document.pages.length) return;
        const revision = this.pluginRevision;
        const epoch = this.pluginDocumentEpoch;
        const what = count === 1 ? "this page" : `these ${count} pages`;
        void ConfirmModal.confirm(this.app, {
          title: count === 1 ? "Delete 1 page?" : `Delete ${count} pages?`,
          message: `Everything on ${what} goes with it. Undo (Cmd/Ctrl+Z) brings it back.`,
          cta: "Delete",
        }).then((yes) => {
          if (
            !yes ||
            this.surface !== surface ||
            this.pluginDocumentEpoch !== epoch ||
            this.pluginRevision !== revision ||
            this.isProtected() ||
            !pages.every((page) => surface.document.pages.includes(page))
          )
            return;
          surface.applyCommand(new RemovePages(pages));
          this.sidebar?.flush();
          this.requestSave();
          new Notice(
            `Deleted ${count === 1 ? "1 page" : `${count} pages`}. Undo (Cmd/Ctrl+Z) brings ${count === 1 ? "it" : "them"} back.`,
          );
        });
        return;
      }
    }
    this.sidebar?.flush();
    this.requestSave();
  }

  /** Copy the PDF text under the highlights on the page in view. */
  copyHighlightedText(): void {
    this.surface?.copyHighlightedText();
  }

  /**
   * Copy a link that opens this notebook on page `index` (0-based), in the
   * vault's own link style: `[[Physics.ink#page=3|Physics, page 3]]`.
   * GoodNotes' address bar always holds one; here `setEphemeralState` reads
   * it back. Defaults to the page being read.
   */
  copyPageLink(index = this.surface?.currentPage ?? 0): void {
    const file = this.file;
    if (!file) return;
    const page = index + 1;
    const link = this.app.fileManager.generateMarkdownLink(
      file,
      "",
      `#page=${page}`,
      pageLinkLabel(file.basename, page),
    );
    void writeSystemText(link).then(
      () => new Notice(`Link to page ${page} copied.`),
      () => new Notice("FolioWorks could not use the clipboard here."),
    );
  }

  // --- The ⋯ panel -----------------------------------------------------------

  private stripActionEnabled(id: MoreActionId): boolean {
    const page = this.surface?.document.pages[this.surface.currentPage];
    if (!page) return false;
    if (["duplicate-page", "delete-page"].includes(id) && (this.isSinglePage || this.isPractice))
      return false;
    if (
      ["page-template", "save-template", "page-title", "bookmark-page"].includes(id) &&
      this.isPractice
    )
      return false;
    if (id === "clear-page" && !page.strokes.length) return false;
    return true;
  }

  private runStripAction(id: MoreActionId, _anchor: HTMLElement): void {
    const surface = this.surface;
    if (!surface || !this.stripActionEnabled(id)) return;
    const index = surface.currentPage;
    switch (id) {
      case "dark-pages":
        void this.plugin.setPageAppearance(surface.paperTheme.night ? "light" : "dark");
        break;
      case "shortcuts":
        this.toggleShortcuts();
        break;
      case "home-link":
        this.copyHomeLink();
        break;
      case "collapse-menu":
        this.writingControls?.setMenuVisible(false);
        return;
      case "fullscreen":
        this.runCompanionAction("distraction-free");
        break;
      case "no-touch":
        this.runCompanionAction("prevent-scrolling");
        break;
      case "go-to-page": {
        const modal = new Modal(this.app);
        modal.contentEl.createEl("h2", { text: "Go to page" });
        const input = modal.contentEl.createEl("input", {
          type: "number",
          value: String(index + 1),
          attr: {
            min: "1",
            max: String(surface.document.pages.length),
            "aria-label": "Page number",
          },
        });
        const go = (): void => {
          const n = Number(input.value);
          if (!Number.isInteger(n) || n < 1 || n > surface.document.pages.length) {
            input.setCustomValidity("Enter a page number in this notebook.");
            input.reportValidity();
            return;
          }
          surface.goToPage(n - 1, true);
          modal.close();
        };
        modal.contentEl
          .createEl("button", { text: "Go", cls: "mod-cta" })
          .addEventListener("click", go);
        input.addEventListener("keydown", (event) => {
          if (event.key === "Enter") go();
        });
        modal.open();
        input.focus();
        input.select();
        break;
      }
    }
  }

  /**
   * The `obsidian://open` link to this notebook, for a home-screen shortcut
   * (the Shortcuts app's "Open URLs" on an iPad) or a bookmark.
   */
  copyHomeLink(): void {
    const file = this.file;
    if (!file) return;
    const link = obsidianOpenUri(this.app.vault.getName(), file.path);
    void writeSystemText(link).then(
      () =>
        new Notice(
          "Link copied. On an iPad, paste it into a Shortcuts shortcut's Open URLs, " +
            "then add the shortcut to your Home Screen.",
          8000,
        ),
      () => new Notice("FolioWorks could not use the clipboard here."),
    );
  }

  /**
   * The keyboard and stylus shortcuts in a pop-up (? on the page, the
   * command, the ⋯ panel); asked again while it shows, it closes.
   */
  toggleShortcuts(): void {
    const open = this.shortcuts;
    this.shortcuts = null;
    if (open?.shown) {
      open.close();
      return;
    }
    const modal = new ShortcutsModal(this.app, Platform.isMacOS || Platform.isIosApp);
    modal.open();
    this.shortcuts = modal;
  }

  // --- Templates ------------------------------------------------------------

  /**
   * Open GoodNotes' "Add Page" popover on `anchor`, for page `ref`. A second
   * tap on the same control closes it.
   */
  pluginPickersReady(): boolean {
    return this.surface !== null && this.file !== null;
  }

  private pluginPreview(
    backdrop: SyntheticBackdrop,
    geometry: PageGeometry,
    width: number,
  ): string {
    const canvas = createEl("canvas");
    paintTemplatePreview(canvas, backdrop, geometry, width);
    return canvas.toDataURL();
  }

  /** The `templates` capability's recent templates for page `id`: its paper first, then the recents. */
  pluginRecentTemplates(view: string, epoch: number, id: string): RecentTemplates {
    const doc = this.doc;
    const index = this.pluginPageIndex(view, epoch, id);
    const page = doc.pages[index];
    if (!page || doc.single || this.isPractice) throw new Error("This page cannot add pages");
    const cards = popoverTemplates(paperTemplateFor(doc.pages, index), this.loadRecentTemplates());
    const resolve = (): number => {
      const current = this.doc === doc ? doc.pages.indexOf(page) : -1;
      if (current < 0) throw new Error("The template target page is no longer available");
      return current;
    };
    return {
      choices: cards.map((card, i) => ({
        id: String(i),
        label: card.label,
        description: paperLabel(card.backdrop),
        image: this.pluginPreview(card.backdrop, page.geometry, 64),
      })),
      add: (choice, position) => {
        const card = cards[Number(choice)];
        if (!card || String(Number(choice)) !== choice) throw new Error("Unknown template");
        this.addTemplatePage(card.backdrop, page.geometry, position, resolve());
      },
    };
  }

  /** The template target page `id`, or a throw when it has gone. */
  private pluginTemplatePage(view: string, epoch: number, id: string): number {
    const index = this.pluginPageIndex(view, epoch, id);
    if (index < 0) throw new Error("The template target page is no longer available");
    return index;
  }

  /**
   * Where the full template picker starts for page `id`: the paper, size
   * and orientation of the page (adding next to a cover preselects the
   * notebook's paper, never the cover). Null, after telling the user, when
   * the notebook cannot take it.
   */
  pluginTemplateStart(
    view: string,
    epoch: number,
    id: string,
    target: TemplateTarget,
  ): TemplateStart | null {
    const index = this.pluginTemplatePage(view, epoch, id);
    if (this.isProtected() || this.refusePractice()) return null;
    if (target.mode === "add" && this.refuseSinglePage()) return null;
    const page = this.doc.pages[index];
    if (!page) return null;
    const reference =
      target.mode === "add" ? paperTemplateFor(this.doc.pages, index) : page.backdrop;
    const initial: SyntheticBackdrop = reference.kind === "pdf" ? { kind: "blank" } : reference;
    const size = sizeOf(page.geometry);
    const sizeId = size?.sizeId ?? KEEP_SIZE;
    return {
      paper: { ruling: initial.kind, color: paperColorOf(initial), style: paperStyleOf(initial) },
      // A change keeps the page's size unless the user picks another one.
      size: {
        sizeId: target.mode === "change" ? KEEP_SIZE : sizeId,
        landscape: size?.landscape ?? page.geometry.width > page.geometry.height,
      },
      keepSize: sizeId === KEEP_SIZE || target.mode === "change",
    };
  }

  /** The template browser of the full picker, for page `id`. */
  pluginTemplateBrowser(
    view: string,
    epoch: number,
    id: string,
    element: HTMLElement,
    options: HostTemplateBrowserOptions,
  ): HostTemplateBrowser {
    const page = this.doc.pages[this.pluginTemplatePage(view, epoch, id)];
    if (!page) throw new Error("The template target page is no longer available");
    const browser = mountTemplateBrowser(element, this.paperLibrary(), page.geometry, options);
    this.templateBrowsers.add(browser);
    return {
      ...browser,
      dispose: () => {
        this.templateBrowsers.delete(browser);
        browser.dispose();
      },
    };
  }

  /**
   * Apply the full picker's choice to page `id`: a new page next to it, or
   * its template changed. One undo step either way.
   */
  async applyPluginTemplate(
    view: string,
    epoch: number,
    id: string,
    target: TemplateTarget,
    choice: HostTemplateChoice,
  ): Promise<void> {
    const ref = this.pluginTemplatePage(view, epoch, id);
    const position = target.mode === "add" ? target.position : "after";
    if (choice.kind === "library") {
      await this.applyPaper(choice.entry as PaperEntry, target.mode, position, ref);
      return;
    }
    const page = this.doc.pages[ref];
    if (!page) return;
    const { paper, size } = choice;
    const backdrop = styledBackdrop(
      paper.ruling as Ruling,
      paper.color as PaperColorId,
      paper.style,
    );
    const geometry = size.sizeId === KEEP_SIZE ? null : sizeGeometry(size.sizeId, size.landscape);
    if (target.mode === "add") {
      this.addTemplatePage(backdrop, geometry ?? page.geometry, position, ref);
      return;
    }
    if (!this.surface || this.isProtected()) return;
    this.surface.applyCommand(new SetPageTemplate(page, backdrop, geometry ?? undefined));
    this.rememberTemplate(backdrop);
    this.requestSave();
  }

  /** "Save page as template" for page `id`. */
  async savePluginPageTemplate(
    view: string,
    epoch: number,
    id: string,
    current: () => boolean,
  ): Promise<void> {
    if (!current()) return;
    const index = this.pluginTemplatePage(view, epoch, id);
    const note = this.file;
    const surface = this.surface;
    const document = this.doc;
    const page = document.pages[index];
    const library = this.paperLibrary();
    if (!note || !surface || surface.document !== document || !page || !library) return;
    const live = () =>
      current() &&
      this.file === note &&
      this.doc === document &&
      this.surface === surface &&
      surface.document === document &&
      document.pages.includes(page);
    const name = page.title?.trim() || `${stripInkSuffix(note.basename)} page ${index + 1}`;
    const progress = new Notice("FolioWorks: saving the page as a template…", 0);
    try {
      const bytes = await exportPagesToPdf([page], this.previewSources(), {
        title: name,
        cancelled: () => !live(),
      });
      if (live()) await library.addPdf(bytes, name, live);
    } catch (error) {
      if (live())
        new Notice(
          `FolioWorks: couldn't save the page as a template — ${errorMessage(error)}`,
          8000,
        );
    } finally {
      progress.hide();
    }
  }

  /** The template browsers open now, for their previews to follow PDF pages as they render. */
  private readonly templateBrowsers = new Set<TemplateBrowserWidget>();

  /** My templates (`model/paper-library.ts`), drawn by the thumbnails' painter. */
  private paperLibrary(): VaultPaperLibrary | undefined {
    const painter = this.thumbBackdrops;
    if (!painter) return undefined;
    return new VaultPaperLibrary(
      this.app,
      () => normalizeFolder(this.settings.templateFolder) || "FineNotesX templates",
      (canvas, backdrop, geometry, cssWidth) => {
        const page: Page = {
          id: "paper",
          kind: "ink",
          geometry,
          backdrop,
          strokes: [],
          images: [],
          textBoxes: [],
        };
        renderPageThumbnail(canvas, page, painter, cssWidth, window.devicePixelRatio || 1, {
          usePressure: false,
          highlighterAlpha: this.settings.highlighterAlpha,
        });
      },
      () => this.plugin.openTemplateGallery(),
      (path) => void this.plugin.openShareTemplate(path),
    );
  }

  /**
   * Put a paper from My templates on a new page (`add`) or on page `ref`
   * (`change`). The notebook gets its own copy of the paper's PDF beside it,
   * once (`existingCopy`), and the page takes the paper's shape at the
   * notebook's width.
   */
  private async applyPaper(
    entry: PaperEntry,
    mode: "add" | "change",
    position: InsertPosition,
    ref: number,
  ): Promise<void> {
    const note = this.file;
    const surface = this.surface;
    if (!note || !surface || this.isProtected()) return;
    if (mode === "add" && this.refuseSinglePage()) return;
    if (entry.generated) {
      const page = surface.document.pages[ref];
      if (!page) return;
      const backdrop = cloneGeneratedBackdrop(entry.generated.backdrop);
      const geometry = { ...entry.generated.geometry };
      if (mode === "add") {
        const doc = surface.document;
        const insert = pageFromTemplate(
          doc,
          insertIndexFor(position, ref, doc.pages.length),
          backdrop,
          geometry,
        );
        surface.applyCommand(new AddPage(insert.index, insert.page));
        surface.goToPage(insert.index, true);
      } else {
        surface.applyCommand(new SetPageTemplate(page, backdrop, geometry));
      }
      this.rememberTemplate(backdrop);
      this.requestSave();
      return;
    }
    const source = this.app.vault.getFileByPath(entry.path);
    if (!source) {
      new Notice("FolioWorks: that template's file is gone from the vault.");
      return;
    }
    let path: string;
    try {
      const name = paperName(entry.path);
      const shown = [
        ...new Set(
          surface.document.pages.flatMap((p) =>
            p.backdrop.kind === "pdf" ? [p.backdrop.path] : [],
          ),
        ),
      ].map((shownPath) => ({
        path: shownPath,
        size: this.app.vault.getFileByPath(shownPath)?.stat.size ?? -1,
      }));
      path =
        existingCopy(shown, name, source.stat.size) ??
        (
          await saveImageAttachment(
            this.app,
            {
              bytes: await this.app.vault.readBinary(source),
              mime: "application/pdf",
              ext: "pdf",
              width: 0,
              height: 0,
            },
            `${PAPER_COPY_PREFIX}${name}`,
            note.path,
            this.attachmentFolder("images"),
          )
        ).path;
    } catch (error) {
      new Notice(`FolioWorks: couldn't use that template — ${errorMessage(error)}`, 8000);
      return;
    }
    // The view may have changed while the copy saved.
    if (this.surface !== surface || this.file !== note || this.isProtected()) return;
    const page = surface.document.pages[ref];
    if (!page) return;
    const backdrop = paperBackdrop(path, entry.page);
    const geometry = paperGeometry(entry, page.geometry.width);
    if (mode === "add") {
      const doc = surface.document;
      const insert = pageFromTemplate(
        doc,
        insertIndexFor(position, ref, doc.pages.length),
        backdrop,
        geometry,
      );
      surface.applyCommand(new AddPage(insert.index, insert.page));
      surface.goToPage(insert.index, true);
    } else {
      surface.applyCommand(new SetPageTemplate(page, backdrop, geometry));
    }
    this.requestSave();
  }

  /**
   * "Change cover" for cover page `index`: the design × colour picker, hung
   * from the thumbnail's "…" button. Each tap is one undoable `changeCover`
   * (the backdrop through `SetBackdrop`, the title recoloured to match). A
   * second tap on the same button closes it.
   */
  pluginCoverChoices(view: string, epoch: number, id: string): CoverChoices {
    const doc = this.doc;
    const index = this.pluginPageIndex(view, epoch, id);
    const page = this.doc.pages[index];
    const check = (): SyntheticBackdrop => {
      if (
        !page ||
        this.doc !== doc ||
        !doc.pages.includes(page) ||
        page.backdrop.kind === "pdf" ||
        !isCoverRuling(page.backdrop.kind)
      )
        throw new Error("The cover page is no longer available");
      return page.backdrop;
    };
    check();
    const previews = new Map<string, string>();
    return {
      read: () => {
        const backdrop = check();
        const color = backdrop.paperColor ?? COVER_COLORS[0].color;
        return {
          selected: backdrop.kind,
          color,
          colors: COVER_COLORS.map((choice) => ({ label: choice.label, color: choice.color })),
          choices: COVER_SECTIONS.flatMap((section) =>
            section.templates.map((template) => {
              const key = `${template.ruling}/${color}/${page.geometry.width}/${page.geometry.height}`;
              let image = previews.get(key);
              if (!image) {
                image = this.pluginPreview(
                  { kind: template.ruling, paperColor: color },
                  page.geometry,
                  56,
                );
                previews.set(key, image);
              }
              return {
                id: template.ruling,
                label: template.name.replace(/ cover$/, ""),
                group: section.title,
                image,
              };
            }),
          ),
        };
      },
      change: (design, color) => {
        const now = check();
        if (!this.surface || this.isProtected()) return;
        if (!isCoverRuling(design)) throw new Error("Unknown cover design");
        if (now.kind === design && now.paperColor === color) return;
        const command = changeCover(page, { kind: design, paperColor: color });
        if (command) this.surface.applyCommand(command);
      },
    };
  }

  private addTemplatePage(
    backdrop: SyntheticBackdrop,
    geometry: PageGeometry,
    position: InsertPosition,
    ref: number,
  ): void {
    if (!this.surface || this.isProtected() || this.refuseSinglePage()) return;
    const doc = this.surface.document;
    const index = insertIndexFor(position, ref, doc.pages.length);
    const insert = pageFromTemplate(doc, index, backdrop, geometry);
    this.surface.applyCommand(new AddPage(insert.index, insert.page));
    // Glide onto the new page, as GoodNotes does after "Add page".
    this.surface.goToPage(insert.index, true);
    this.rememberTemplate(backdrop);
    this.requestSave();
  }

  // --- Images ---------------------------------------------------------------

  /**
   * The toolbar's image menu, on `anchor`. A second tap on the button closes
   * it. Entries come from `imageMenuEntries()`, so a feature that registered
   * one (see image-menu.ts) appears here without this view knowing of it.
   */
  /** A plugin's SVG picture, placed like any other (the `content` capability). */
  async insertPluginSvg(svg: string, name: string, placement: HostPlacement): Promise<boolean> {
    if (this.isProtected()) return false;
    const placed = await this.insertImageBytes(
      new TextEncoder().encode(svg).buffer,
      "image/svg+xml",
      name,
      this.pluginImageOptions(placement),
    );
    return placed !== null;
  }

  /**
   * A picture of a plugin's library, read from the vault and placed. Nothing
   * is placed when the note, the view or the plugin's document changed
   * while the file was read.
   */
  async insertPluginLibraryImage(
    path: string,
    placement: HostPlacement,
    current: () => boolean,
  ): Promise<boolean> {
    if (this.isProtected() || !this.file) return false;
    const surface = this.surface;
    const file = this.file;
    const image = this.app.vault.getFileByPath(path);
    if (!image) throw new Error("Unknown picture");
    const bytes = await this.app.vault.readBinary(image);
    if (this.surface !== surface || this.file !== file || this.isProtected() || !current())
      return false;
    const placed = await this.insertImageBytes(
      bytes,
      mimeForExtension(image.extension) ?? "image/png",
      image.basename,
      this.pluginImageOptions(placement),
    );
    return placed !== null;
  }

  /** Where a plugin's picture goes, and whether it becomes a sticky note. */
  private pluginImageOptions(placement: HostPlacement): InsertImageOptions {
    const point = placement.at
      ? this.surface?.pagePointAtClient(placement.at.x, placement.at.y)
      : null;
    const sticky = placement.sticky;
    return {
      ...(point ? { pageIndex: point.pageIndex, center: { x: point.x, y: point.y } } : {}),
      ...(sticky
        ? {
            configure: (image: ImageElement) => {
              image.sticky = {
                color: sticky.color,
                ...(sticky.type === "index-tab" ? { type: sticky.type } : {}),
                strokes: [],
              };
            },
          }
        : {}),
    };
  }

  /** The radial pen menu's palette for `slot`, while a plugin fills it. */
  private companionPalette(slot: QuickPaletteSlot): QuickPalette | null {
    const registry = this.plugin.pluginCompanion;
    const view = this.pluginView;
    if (view === null || !registry.has(slot)) return null;
    const ink = (): { color: string } => ({ color: this.toolState.color });
    return {
      items: () => registry.items(slot, view, ink()),
      choose: (id, at) => registry.choose(slot, view, id, at, ink()),
    };
  }

  private pluginImageEntries(pdf: boolean) {
    return pdf
      ? [
          { id: "files", icon: "file-text", label: "From files", run: () => this.importPdf() },
          {
            id: "vault",
            icon: "folder-open",
            label: "From vault",
            run: () => this.importPdf(true),
          },
        ]
      : imageMenuEntries();
  }

  pluginImageSources(pdf: boolean) {
    return this.pluginImageEntries(pdf).map((entry) => ({
      id: entry.id,
      label: entry.label,
      icon: entry.icon,
      enabled: !pdf || (this.pdfImporter?.current() ?? false),
    }));
  }

  insertPluginImage(pdf: boolean, source: string, current: () => boolean = () => true): void {
    if (this.isProtected() || !this.file) return;
    if (pdf && !this.pdfImporter?.current()) return;
    const entry = this.pluginImageEntries(pdf).find((item) => item.id === source);
    if (!entry) throw new Error("Unavailable image source");
    if (!pdf && source === "scan") {
      this.scanDocument();
      return;
    }
    const run: (context: ImageMenuContext) => void = entry.run;
    run(this.imageMenuContext(current));
  }

  private imageMenuContext(current: () => boolean): ImageMenuContext {
    const surface = this.surface;
    const note = this.file;
    const revision = this.pluginRevision;
    const page = surface?.document.pages[surface.currentPage];
    const live = (): boolean =>
      current() &&
      this.surface === surface &&
      this.file === note &&
      this.pluginRevision === revision &&
      !!page &&
      !!surface?.document.pages.includes(page);
    const placement = (options?: InsertImageOptions): InsertImageOptions => ({
      ...options,
      pageIndex:
        options?.pageIndex ?? (surface && page ? surface.document.pages.indexOf(page) : -1),
    });
    return {
      app: this.app,
      notePath: this.file?.path ?? "",
      host: this.contentEl,
      insertBytes: (bytes, mime, name, options) =>
        this.insertImageBytes(bytes, mime, name, placement(options), live),
      insertVaultFile: (path, options) => this.insertImageFromVault(path, placement(options), live),
    };
  }

  /**
   * Save picture bytes as an attachment of this note and place them on a
   * page, selected — the one call every way of getting a picture in goes
   * through (Photos, the camera, and later scanning and AI generation).
   *
   * The bytes are decoded and, where it helps, downscaled to 2048 px and
   * re-encoded (JPEG 0.85; PNG when transparent; GIF and SVG untouched — see
   * `prepareImageBytes`). The file lands where the user's attachment setting
   * says, named after `suggestedName` (or "Image <timestamp>" when that is
   * generic). The placement is one `InsertImage`, so Undo takes it back; the
   * attachment file stays in the vault, as Obsidian's own pasted images do.
   *
   * Resolves with the placed element, or `null` when nothing was placed —
   * the note is protected, the view closed, or the bytes are not a picture
   * (a notice tells the user which).
   */
  async insertImageBytes(
    bytes: ArrayBuffer,
    mime: string,
    suggestedName: string,
    options: InsertImageOptions = {},
    current: () => boolean = () => true,
  ): Promise<ImageElement | null> {
    if (!current() || this.isProtected()) return null;
    const note = this.file;
    const surface = this.surface;
    if (!note || !surface) return null;
    const progress = new Notice("FolioWorks: adding the picture…", 0);
    try {
      const prepared = await prepareImageBytes(bytes, mime);
      if (!current() || this.isProtected()) return null;
      const file = await saveImageAttachment(
        this.app,
        prepared,
        suggestedName,
        note.path,
        this.attachmentFolder("images"),
      );
      if (!current() || this.file !== note || this.surface !== surface || this.isProtected())
        return null;
      return this.placeImage(file.path, prepared.width, prepared.height, options);
    } catch (error) {
      const message = errorMessage(error);
      new Notice(`FolioWorks: couldn't add that picture — ${message}`, 8000);
      return null;
    } finally {
      progress.hide();
    }
  }

  /**
   * A picture pasted from the system clipboard (Cmd/Ctrl+V, or the press
   * menu's Paste, centred on `at`): saved as an attachment and placed like
   * one from Photos. Errors end in a notice.
   */
  private async pastePictureFile(
    file: File,
    at?: { pageIndex: number; x: number; y: number },
  ): Promise<void> {
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch (error) {
      const message = errorMessage(error);
      new Notice(`FolioWorks: couldn't paste that picture — ${message}`, 8000);
      return;
    }
    const options = at ? { pageIndex: at.pageIndex, center: { x: at.x, y: at.y } } : {};
    await this.insertImageBytes(bytes, file.type, file.name || "Pasted image", options);
  }

  /**
   * Place a picture that is already in the vault, by its path — nothing is
   * copied, so two notes (or two spots on one page) can show one file.
   * Resolves with the placed element, or `null` (see {@link insertImageBytes}).
   */
  async insertImageFromVault(
    path: string,
    options: InsertImageOptions = {},
    current: () => boolean = () => true,
  ): Promise<ImageElement | null> {
    if (!current() || this.isProtected()) return null;
    const file = this.app.vault.getFileByPath(path);
    const note = this.file;
    const surface = this.surface;
    if (!file || !surface) return null;
    try {
      const bytes = await this.app.vault.readBinary(file);
      const size = await measureImage(bytes, mimeForExtension(file.extension) ?? "");
      if (!current() || this.file !== note || this.surface !== surface || this.isProtected())
        return null;
      return this.placeImage(file.path, size.width, size.height, options);
    } catch (error) {
      const message = errorMessage(error);
      new Notice(`FolioWorks: couldn't place ${file.name} — ${message}`, 8000);
      return null;
    }
  }

  /**
   * Put an image of natural size `width × height` on a page through the
   * surface's undo stack, and select it. By default: the page in view,
   * centred in its visible part, fitted inside 60 % of the page.
   */
  private placeImage(
    path: string,
    width: number,
    height: number,
    options: InsertImageOptions,
  ): ImageElement | null {
    const surface = this.surface;
    if (!surface || this.isProtected()) return null;
    const doc = surface.document;
    const index = Math.max(
      0,
      Math.min(doc.pages.length - 1, options.pageIndex ?? surface.currentPage),
    );
    const page = doc.pages[index];
    if (!page) return null;
    // Centred on a point: the "visible area" is a speck around it.
    const c = options.center;
    const around = c ? { minX: c.x - 1, minY: c.y - 1, maxX: c.x + 1, maxY: c.y + 1 } : null;
    const box =
      options.box ??
      placeImageBox({ width, height }, page.geometry, around ?? surface.visibleRegion(index));
    const image = newImageElement(doc, path, box);
    options.configure?.(image);
    surface.applyCommand(new InsertImage(page.id, image, page));
    if (options.select !== false) surface.selectImage(page.id, image.id, index);
    return image;
  }

  /**
   * File a sticker saved from a selection in the collection the stickers
   * plugin offers ("My stickers" of the stickers folder), under a free name,
   * and say where it went.
   */
  private prepareStickerSave(selected: () => boolean): StickerSaveTarget | null {
    const note = this.file;
    const surface = this.surface;
    const document = surface?.document;
    const revision = this.pluginRevision;
    const offers = this.plugin.pluginSelectionSaves;
    const offer = offers.get("stickers");
    if (!note || !surface || !offer) return null;
    const folder = `${libraryFolderOf(offer.library, this.settings)}/${offer.collection}`;
    const current = (): boolean =>
      this.file === note &&
      this.surface === surface &&
      surface.document === document &&
      this.pluginRevision === revision &&
      offers.get("stickers") === offer &&
      selected();
    return {
      current,
      save: async (png, width, height) => {
        const prepared = { bytes: png, mime: "image/png", ext: "png", width, height };
        const file = await saveImageAttachment(
          this.app,
          prepared,
          "Sticker",
          note.path,
          folder,
          current,
        );
        new Notice(`FolioWorks: saved as a sticker in ${folder} (${file.basename}).`);
      },
    };
  }

  registerPdfImporter(current: () => boolean, handler: PdfImportHandler): Disposable {
    const binding = { current, handler, dialogs: new Set<{ close(): void }>() };
    this.pdfImporter = binding;
    return {
      dispose: () => {
        if (this.pdfImporter !== binding) return;
        this.pdfImporter = null;
        for (const dialog of binding.dialogs) dialog.close();
        binding.dialogs.clear();
      },
    };
  }

  /** Import an unchanged PDF attachment or reference an existing vault PDF. */
  importPdf(fromVault = false): void {
    if (this.isProtected() || !this.file || !this.surface || this.refusePractice()) return;
    const binding = this.pdfImporter;
    if (!binding?.current()) return;
    if (this.isSinglePage) {
      new Notice("Convert this single page to a notebook before importing a PDF.");
      return;
    }
    const note = this.file;
    const surface = this.surface;
    const document = surface.document;
    const current = (): boolean =>
      this.pdfImporter === binding &&
      binding.current() &&
      this.file === note &&
      this.surface === surface &&
      surface.document === document &&
      !this.isProtected();
    if (fromVault) {
      const picker = new VaultPdfSuggestModal(
        this.app,
        (file) => {
          if (current()) void this.importVaultPdf(file.path);
        },
        () => binding.dialogs.delete(picker),
      );
      binding.dialogs.add(picker);
      picker.open();
    } else {
      void pickImageFile(this.contentEl, false, "application/pdf,.pdf").then((file) => {
        if (file && current()) void this.importPdfFile(file);
      });
    }
  }

  async importVaultPdf(path: string): Promise<void> {
    const file = this.app.vault.getFileByPath(path);
    if (!file) return;
    await this.preparePdfImport(() => this.app.vault.readBinary(file), file.name, path);
  }

  private async handleFileDrop(event: DragEvent): Promise<void> {
    const transfer = event.dataTransfer;
    // A practice file takes handwriting only.
    if (!transfer || this.isPractice) return;
    const isPdf = (file: File) =>
      normalizeMime(file.type) === "application/pdf" || /\.pdf$/i.test(file.name);
    const files = Array.from(transfer.files).filter(
      (file) =>
        isPdf(file) || isImagePath(file.name) || normalizeMime(file.type).startsWith("image/"),
    );
    const path = vaultPathFromDrop(
      transfer.getData("text/plain") || transfer.getData("text/uri-list"),
    );
    const resolved =
      path &&
      (this.app.vault.getFileByPath(path) ??
        this.app.metadataCache.getFirstLinkpathDest(path, this.file?.path ?? ""));
    const vaultFile =
      resolved && (/\.pdf$/i.test(resolved.path) || isImagePath(resolved.path)) ? resolved : null;
    if (!files.length && !vaultFile) return;
    event.preventDefault();
    event.stopPropagation();
    if (vaultFile) {
      if (/\.pdf$/i.test(vaultFile.path)) await this.importVaultPdf(vaultFile.path);
      else await this.insertImageFromVault(vaultFile.path);
      return;
    }
    const note = this.file;
    const surface = this.surface;
    const document = surface?.document;
    for (const file of files) {
      if (
        this.file !== note ||
        this.surface !== surface ||
        surface?.document !== document ||
        this.isProtected()
      )
        return;
      if (isPdf(file)) await this.importPdfFile(file);
      else {
        try {
          const bytes = await file.arrayBuffer();
          if (
            this.file !== note ||
            this.surface !== surface ||
            surface?.document !== document ||
            this.isProtected()
          )
            return;
          await this.insertImageBytes(bytes, file.type, file.name);
        } catch (error) {
          new Notice(`FolioWorks: couldn't read ${file.name} — ${errorMessage(error)}`, 8000);
        }
      }
    }
  }

  private async importPdfFile(file: File): Promise<void> {
    await this.preparePdfImport(() => file.arrayBuffer(), file.name);
  }

  private async preparePdfImport(
    read: () => Promise<ArrayBuffer>,
    name: string,
    savedPath?: string,
  ): Promise<void> {
    const note = this.file;
    const surface = this.surface;
    const binding = this.pdfImporter;
    if (!note || !surface || !binding?.current() || this.isProtected()) return;
    if (this.isSinglePage) {
      new Notice("Convert this single page to a notebook before importing a PDF.");
      return;
    }
    const document = surface.document;
    const current = (): boolean =>
      this.pdfImporter === binding &&
      binding.current() &&
      this.file === note &&
      this.surface === surface &&
      surface.document === document &&
      !this.isProtected();
    const progress = new Notice("FolioWorks: reading PDF pages…", 0);
    let running = true;
    let finished = false;
    let phase: "ready" | "reading" | "read" | "measuring" | "measured" | "chosen" = "ready";
    let bytes: ArrayBuffer | null = null;
    let pages: Awaited<ReturnType<typeof measurePdfPages>> = [];
    const active = (): boolean => running && current();
    const finish = (): void => {
      if (!finished) progress.hide();
      finished = true;
    };
    try {
      await binding.handler.prepare({
        get current() {
          return active();
        },
        read: async () => {
          if (!active() || phase !== "ready") throw new Error("The PDF import is unavailable.");
          phase = "reading";
          bytes = await read();
          if (active()) phase = "read";
        },
        measure: async () => {
          if (!active() || phase !== "read" || !bytes)
            throw new Error("The PDF import is unavailable.");
          phase = "measuring";
          pages = await measurePdfPages(bytes);
          if (active()) phase = "measured";
        },
        choose: () => {
          if (!active() || phase !== "measured" || !bytes)
            throw new Error("The PDF import is unavailable.");
          phase = "chosen";
          const item: ScanItem = { kind: "pdf", bytes, name, savedPath, pages: [] };
          let open = true;
          const modal = new PdfImportModal(
            this.app,
            name,
            pages.length,
            async (indices) => {
              const canInsert = (): boolean => open && current();
              if (!canInsert()) return false;
              item.pages = indices.map((page) => ({ ...pages[page], page }));
              return this.insertScans([item], "Import PDF", canInsert);
            },
            (job) => binding.handler.insert(job),
            () => open && current(),
            () => {
              open = false;
              binding.dialogs.delete(modal);
            },
          );
          binding.dialogs.add(modal);
          modal.open();
        },
        failure: (error) => {
          if (active())
            new Notice(`FolioWorks: couldn't import PDF — ${errorMessage(error)}`, 8000);
        },
        finish,
      });
    } finally {
      running = false;
      finish();
    }
  }

  // --- Scanning -------------------------------------------------------------

  /**
   * "Scan document" (the image menu's entry and the command): the scan
   * sheet, and in the same tap the camera — on a desktop, a file picker for
   * a photo taken elsewhere. Must run synchronously inside the user's tap
   * (see `ScanSheet.pickPhoto`); if the picker does not open, the sheet's own
   * Take photo / Choose buttons are a fresh tap.
   */
  scanDocument(): void {
    if (!this.plugin.runPluginCommand("images/scan", this.pluginView))
      this.openPluginScanner(
        () => true,
        () => {},
      );
  }

  openPluginScanner(current: () => boolean, closed: () => void): Disposable {
    if (this.isProtected() || !this.file || !this.surface || this.refusePractice()) {
      closed();
      return { dispose() {} };
    }
    const surface = this.surface;
    const note = this.file;
    const revision = this.pluginRevision;
    const anchor = surface.document.pages[surface.currentPage];
    const live = (): boolean =>
      current() &&
      this.surface === surface &&
      this.file === note &&
      this.pluginRevision === revision &&
      surface.document.pages.includes(anchor);
    const sheet = new ScanSheet(this.app, {
      multiPage: !this.isSinglePage,
      insert: (scans) => this.insertScans(scans, undefined, live, anchor),
      closed,
    });
    sheet.open();
    sheet.pickPhoto(Platform.isMobile);
    return { dispose: () => sheet.close() };
  }

  /**
   * Save finished scans as attachments of this note and put them in as
   * **one** undo step: new pages after the one in view — a photo scan as a
   * page holding its picture, a PDF as PDF-backed pages, one per PDF page
   * (`buildScanInsert`: `AddPage` + `InsertImage` in one `CompositeCommand`).
   * Not through `insertImageBytes`, which would push an undo step per
   * picture and re-encode a scan that is already encoded. A single page
   * takes a photo scan onto itself instead, and no PDF.
   *
   * A file saved before a later one failed keeps its path, so trying Add
   * again does not save it twice.
   */
  private async insertScans(
    items: ScanItem[],
    label?: string,
    current: () => boolean = () => true,
    anchor?: Page,
  ): Promise<boolean> {
    const note = this.file;
    if (!current() || !note || !this.surface || this.isProtected()) return false;
    const originalSurface = this.surface;
    const now = new Date();
    const photos = items.filter((item) => item.kind === "image").length;
    const saved: SavedItem[] = [];
    let photo = 0;
    for (const item of items) {
      if (!current() || this.isProtected()) return false;
      if (item.kind === "pdf") {
        // A single page cannot take a PDF's pages (the sheet does not offer
        // one there); do not leave its file behind in the vault either.
        if (this.isSinglePage) continue;
        // Saved as it came; the source is only ever read afterwards.
        item.savedPath ??= (
          await saveImageAttachment(
            this.app,
            { bytes: item.bytes, mime: "application/pdf", ext: "pdf", width: 0, height: 0 },
            item.name,
            note.path,
            this.attachmentFolder("images"),
          )
        ).path;
        saved.push({ kind: "pdf", path: item.savedPath, pages: item.pages });
        continue;
      }
      const name = scanFileName(now, photo++, photos);
      item.savedPath ??= (
        await saveImageAttachment(this.app, item, name, note.path, this.attachmentFolder("images"))
      ).path;
      saved.push({ path: item.savedPath, width: item.width, height: item.height });
    }
    // Read the surface again: the view may have closed while the files saved.
    const surface = this.surface;
    if (
      !current() ||
      !surface ||
      surface !== originalSurface ||
      this.file !== note ||
      this.isProtected()
    )
      return false;
    const insert = buildScanInsert(
      surface.document,
      anchor ? surface.document.pages.indexOf(anchor) : surface.currentPage,
      saved,
      label,
    );
    const first = insert?.placed[0];
    if (!insert || !first) {
      if (this.isSinglePage) {
        new Notice("A PDF adds pages, and this is a single page. Convert it to a notebook first.");
      }
      return false;
    }
    surface.applyCommand(insert.command);
    if (insert.addedPages) surface.goToPage(first.pageIndex, true);
    if (first.imageId) surface.selectImage(first.pageId, first.imageId, first.pageIndex);
    this.requestSave();
    if (!insert.addedPages) {
      new Notice(
        "This is a single page, so the scan was placed on it. " +
          "Convert it to a notebook to scan into new pages.",
      );
    }
    return true;
  }

  /**
   * Whether the notebook may not be changed now, saying why: its ink failed
   * to load (the load guard), or it was made read-only in its settings.
   * Reading it (searching, exporting, asking about it) goes through
   * `isDamaged` instead.
   */
  private isProtected(): boolean {
    if (this.unloadingDocument === this.doc || this.fileRevision?.conflict) return true;
    if (this.isDamaged()) return true;
    if (!isReadOnly(this.surface?.document ?? this.doc)) return false;
    // Once every few seconds: a pen held down asks on every sample.
    const now = Date.now();
    if (now - this.readOnlyNoticeAt > READ_ONLY_NOTICE_MS) {
      this.readOnlyNoticeAt = now;
      new Notice(
        "FolioWorks: this notebook is read-only. Turn that off in its settings (the gear).",
      );
    }
    return true;
  }

  /** Whether the notebook's ink failed to load, so it must not even be saved over. */
  private isDamaged(): boolean {
    if (!this.guard.locked) return false;
    new Notice(READ_ONLY_NOTICE);
    return true;
  }

  private static readonly RECENT_TEMPLATES_KEY = "goodobsidian:recent-templates";

  private loadRecentTemplates(): SyntheticBackdrop[] {
    const raw: unknown = this.app.loadLocalStorage(InkView.RECENT_TEMPLATES_KEY);
    if (typeof raw !== "string") return [];
    try {
      return parseRecent(JSON.parse(raw));
    } catch {
      return [];
    }
  }

  private rememberTemplate(backdrop: SyntheticBackdrop): void {
    const next = pushRecent(this.loadRecentTemplates(), backdrop);
    this.app.saveLocalStorage(InkView.RECENT_TEMPLATES_KEY, JSON.stringify(next));
  }

  /**
   * Insert a page after `afterIndex`, with the model's `AddPage` command, on
   * the surface's undo stack — so Cmd/Ctrl+Z removes it again.
   */
  private addPage(afterIndex: number, animate = false): void {
    if (this.isProtected() || this.refuseSinglePage()) return;
    const insert = pageToInsertAfter(this.doc, afterIndex);
    if (!insert || !this.surface) return;
    this.surface.applyCommand(new AddPage(insert.index, insert.page));
    this.surface.goToPage(insert.index, animate);
    this.requestSave();
  }

  /** Keep PDF pages rasterised at the resolution the surface now draws at. */
  private matchPdfResolution(): void {
    if (this.surface && this.backdrops) this.backdrops.setDeviceScale(this.surface.deviceScale);
  }

  /**
   * The toolbar's "Clear page". The page's transcription goes with its ink,
   * and only that page's: the rest of the text layer and everything the user
   * wrote around it stay. Undo brings the ink back, not the transcription;
   * running it again does.
   */
  private clearPage(): void {
    const surface = this.surface;
    const page = this.doc.pages[surface?.currentPage ?? 0];
    if (!surface?.clearStrokes()) return;
    const transcribed = readTextSection(this.noteBody) !== null;
    if (page && transcribed) this.writeTranscripts([{ page, text: "", hash: "" }]);
    // The whole-note hash from before per-page transcription no longer holds.
    this.doc.recognizedHash = undefined;
    this.requestSave();
  }
}

/**
 * The ink of an AI's mark around page box (`x0`, `y0`)-(`x1`, `y1`): a red
 * circle that leaves the box inside it, a red box a little outside it, or a
 * yellow highlighter stroke across it as tall as it. A snapped shape, so it
 * draws as clean geometry and the eraser and lasso take it as any other.
 */
function markStroke(
  doc: InkDocument,
  shape: "circle" | "box" | "highlight",
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): Stroke {
  let max = 0;
  for (const page of doc.pages) {
    for (const stroke of page.strokes) {
      const match = /^s(\d+)$/.exec(stroke.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
  }
  const id = `s${max + 1}`;
  if (shape === "highlight") {
    const cy = (y0 + y1) / 2;
    return {
      id,
      color: "#ffd43b",
      size: Math.max(8, y1 - y0),
      tool: "highlighter",
      pts: [x0, cy, 0.5, x1, cy, 0.5],
      shape: "line",
    };
  }
  // A circle through the box's corners would cut them: grow it by √2 about
  // its middle, so the ellipse goes round what it marks.
  const grow = shape === "circle" ? Math.SQRT2 : 1.08;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hw = ((x1 - x0) / 2) * grow + 4;
  const hh = ((y1 - y0) / 2) * grow + 4;
  const preset = shape === "circle" ? "ellipse" : "rect";
  return {
    id,
    color: "#e03131",
    size: 3,
    tool: "pen",
    pts: presetGeometry(preset, { x: cx - hw, y: cy - hh }, { x: cx + hw, y: cy + hh }, 0.5),
    shape: preset,
  };
}
