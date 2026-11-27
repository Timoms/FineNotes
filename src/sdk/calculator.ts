import type { Disposable, ViewContext } from "./types";

// ------------------------------------------------------------- calculator

export type CalculatorAngle = "deg" | "rad";

export type CalculatorBase = 2 | 8 | 10 | 16;

/**
 * Where a floating window is, in px inside the notebook view, and whether it
 * is folded to its pill. The calculator keeps one for its own window.
 */
export interface FloatingPlace {
  x: number;
  y: number;
  w: number;
  h: number;
  minimised?: true;
}

/** One line of a notebook's calculator history. */
export interface CalculatorHistoryEntry {
  expr: string;
  result: string;
}

/**
 * The `calculator` preference: the calculator's switches, every notebook's
 * history and where its windows were. Shaped as FineNotes has always stored
 * it; `sdk/calculator-engine/calculator-store.ts` (a pure SDK module) reads and
 * edits it.
 */
export interface CalculatorPreference {
  prefs: {
    angle: CalculatorAngle;
    fractions: boolean;
    base: CalculatorBase;
    /** The function keys' tab last used. */
    tab: "basic" | "trig" | "calculus" | "bases" | "memory";
  };
  /** Notebook path → its history, newest first, and when it was last added to. */
  history: Record<string, { entries: CalculatorHistoryEntry[]; at: number }>;
  /** Notebook path → where its graph window was. */
  windows: Record<string, FloatingPlace>;
  /** Where the calculator's window was: one place for every notebook. */
  calcWindow?: FloatingPlace;
}

/** How {@link CalculatorService.drawMath} reads the text. */
export interface CalculatorMathOptions {
  /** The number base digits are read in (10 when absent). */
  base?: CalculatorBase;
  /** A graph's line: run-together letters, = or < at the top. */
  graph?: boolean;
  /** = with whole names, as a worked answer is written. */
  relations?: boolean;
}

/** One line of a graph: its stable id and what was typed. */
export interface CalculatorGraphLine {
  readonly id: string;
  readonly text: string;
}

/** A graph panel the host draws into a plugin element. */
export interface CalculatorGraphPanelOptions {
  /** The angle trig functions are plotted in. */
  angle: () => CalculatorAngle;
  /** Type a line on the calculator's keys: an existing one (by id), or a new one (null). */
  editLine: (id: string | null) => void;
  /** Something about the graph changed (lines, view): redraw what depends on it. */
  changed: () => void;
}

export interface CalculatorGraphPanel extends Disposable {
  /** Paint now rather than on the next frame. */
  paint(): void;
}

/**
 * A graph the calculator shows: the notebook's own graph, shared with the
 * host's graph window, or a graph on a page being edited (Edit graph).
 * The host keeps the graph; the plugin changes its lines through this handle.
 */
export interface CalculatorGraph {
  /** `notebook`: Insert graph adds a new graph; `page`: Update graph changes the one edited. */
  readonly kind: "notebook" | "page";
  /** A page graph's own angle; null for the notebook graph, which uses the calculator's. */
  readonly angle: CalculatorAngle | null;
  /** The lines, in order (copies). */
  lines(): CalculatorGraphLine[];
  /**
   * Add a line typed as `text`. False, changing nothing, when the graph is
   * full or already has that line.
   */
  addLine(text: string): boolean;
  /** Change what line `id` plots. */
  setLine(id: string, text: string): void;
  removeLine(id: string): void;
  /** Draw the graph (canvas, line list, sliders) into `element` until disposed. */
  panel(element: HTMLElement, options: CalculatorGraphPanelOptions): CalculatorGraphPanel;
  /**
   * Insert graph (notebook) or Update graph (page), as one undo step.
   * False when there was nothing to put on the page or the page refused it.
   */
  commit(angle: CalculatorAngle): boolean;
  /** Pop the notebook's graph out into the host's graph window. `Unsupported` for a page graph. */
  popOut(): void;
}

/**
 * Who opens the calculator for the host: Edit graph on a page's graph, and
 * a line of the host's graph window, open the plugin's calculator.
 */
export interface CalculatorGraphEditor {
  /** Open on the keys typing line `id` of the notebook's graph (null: a new line). */
  editLine(view: ViewContext, id: string | null): void;
  /** Open on the graph pane to edit `graph`, a page's graph. */
  editGraph(view: ViewContext, graph: CalculatorGraph): void;
}

/**
 * The `calculator` capability: the host side of the calculator plugin. The
 * plugin owns the calculator window, its keys, history and working; the
 * host keeps what only it can do — putting a calculation on the page as ink
 * or a text box with undo, the notebook's graph and its window, and the math
 * layout shared with the graph window.
 */
export interface CalculatorService {
  /** The notebook path the view's history and graph are kept under ("" for none). */
  notebook(view: ViewContext): string;
  /**
   * `listener` runs when the calculator's settings changed outside the plugin
   * (the settings tab). Released with the view binding.
   */
  onSettingsChanged(view: ViewContext, listener: () => void): Disposable;
  /**
   * The sum (or null) and its answer as handwriting-style ink in the middle
   * of the page in view, at the configured ink height: one undo step. False,
   * with a notice, when it cannot be drawn as ink.
   */
  insertScreen(
    view: ViewContext,
    expression: string | null,
    answer: string,
    base: CalculatorBase,
  ): boolean;
  /** `text` as ink math, or else a text box, in the middle of the page in view: one undo step. */
  insertText(view: ViewContext, text: string): boolean;
  /**
   * Lay `text` out as math into `element`. Null, drawing nothing, when it
   * cannot be read; `ending` is what the layout added at the end (closing
   * boxes) to lay it out.
   */
  drawMath(
    element: HTMLElement,
    text: string,
    options?: CalculatorMathOptions,
  ): { ending: string } | null;
  /** The notebook's graph, shared with the host's graph window. */
  graph(view: ViewContext): CalculatorGraph;
  /** Become the host's graph editor. One at a time: `DuplicateContribution` otherwise. */
  graphEditor(editor: CalculatorGraphEditor): Disposable;
}
