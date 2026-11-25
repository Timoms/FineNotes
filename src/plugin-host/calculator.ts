/**
 * The `calculator` capability: the host side of the calculator plugin. The
 * plugin owns the calculator window, its keys, history and working; the host
 * keeps what only it can do — ink and text boxes on the page with undo, the
 * notebook's graph (shared with the graph window, M7 graph elements), the
 * math layout the graph window shares — and checks everything a plugin hands
 * over before it reaches them.
 *
 * It also keeps the graph editor: Edit graph on a page's graph and a line of
 * the graph window open the plugin's calculator through it.
 *
 * Pure: no DOM, no Obsidian. The notebook view is reached through
 * {@link CalculatorPorts}.
 */

import { PluginHostError } from "../sdk/errors";
import type {
  CalculatorAngle,
  CalculatorBase,
  CalculatorGraph,
  CalculatorGraphEditor,
  CalculatorGraphLine,
  CalculatorMathOptions,
  CalculatorService,
  Disposable,
  PluginId,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

/** The longest text a plugin may put on the page or lay out, in characters. */
export const MAX_CALCULATOR_TEXT = 20_000;
/** The longest graph line, in characters: anything typed on the keys fits. */
export const MAX_GRAPH_LINE = MAX_CALCULATOR_TEXT;

const BASES: readonly CalculatorBase[] = [2, 8, 10, 16];
const ANGLES: readonly CalculatorAngle[] = ["deg", "rad"];

/** A graph as the view keeps it; the host's graph window shares the notebook's. */
export interface HostCalculatorGraph {
  readonly kind: "notebook" | "page";
  readonly angle: CalculatorAngle | null;
  lines(): CalculatorGraphLine[];
  addLine(text: string): boolean;
  setLine(id: string, text: string): void;
  removeLine(id: string): void;
  panel(
    element: HTMLElement,
    options: {
      angle: () => CalculatorAngle;
      editLine: (id: string | null) => void;
      changed: () => void;
    },
  ): { paint(): void; dispose(): void };
  commit(angle: CalculatorAngle): boolean;
  /** Absent for a page graph. */
  popOut?(): void;
}

/** What the notebook view provides. */
export interface CalculatorPorts {
  /** Whether `view` shows a notebook. */
  ready(view: ViewHandle): boolean;
  notebook(view: ViewHandle): string;
  /** Run `listener` when the calculator settings change outside the plugin; returns the undo. */
  watchSettings(view: ViewHandle, listener: () => void): () => void;
  insertScreen(
    view: ViewHandle,
    expression: string | null,
    answer: string,
    base: CalculatorBase,
  ): boolean;
  insertText(view: ViewHandle, text: string): boolean;
  drawMath(
    element: HTMLElement,
    text: string,
    options: Required<CalculatorMathOptions>,
  ): { ending: string } | null;
  graph(view: ViewHandle): HostCalculatorGraph;
}

interface ActiveGraphEditor {
  readonly pluginId: PluginId;
  readonly session: PluginSession;
  readonly editor: CalculatorGraphEditor;
}

/**
 * The plugin that opens the calculator for the host, if one runs. Edit graph
 * and the graph window's lines ask it; without one they say the calculator
 * is off.
 */
export class CalculatorEditorRegistry {
  private active: ActiveGraphEditor | null = null;

  has(): boolean {
    return this.active !== null;
  }

  /** Add the editor; the returned function withdraws it. */
  add(editor: ActiveGraphEditor): () => void {
    this.active = editor;
    return () => {
      if (this.active === editor) this.active = null;
    };
  }

  /** Open the calculator on line `id` of the notebook's graph. False when no plugin can. */
  editLine(view: ViewHandle, id: string | null): boolean {
    const active = this.active;
    const context = active?.session.viewContext(view);
    if (!active || !context) return false;
    active.session.guard(() => active.editor.editLine(context, id))();
    return true;
  }

  /** Open the calculator to edit a page's graph. False when no plugin can. */
  editGraph(view: ViewHandle, graph: HostCalculatorGraph): boolean {
    const active = this.active;
    const context = active?.session.viewContext(view);
    if (!active || !context) return false;
    const checked = checkedGraph(active.session, context, graph);
    active.session.guard(() => active.editor.editGraph(context, checked))();
    return true;
  }
}

/** The plugin's handle on a host graph: every call is checked first. */
function checkedGraph(
  session: PluginSession,
  view: ViewContext,
  graph: HostCalculatorGraph,
): CalculatorGraph {
  const invalid = (message: string): never => {
    throw new PluginHostError("InvalidInput", session.pluginId, message);
  };
  const current = (): void => {
    if (!session.isCurrent(view))
      throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
  };
  const lineText = (text: unknown): string => {
    if (typeof text !== "string" || !text.trim() || text.length > MAX_GRAPH_LINE)
      invalid("Invalid graph line");
    return text as string;
  };
  const knownLine = (id: unknown): string => {
    if (typeof id !== "string" || !graph.lines().some((line) => line.id === id))
      invalid("Unknown graph line");
    return id as string;
  };
  const angle = (value: unknown): CalculatorAngle => {
    if (!ANGLES.includes(value as CalculatorAngle)) invalid("Invalid angle");
    return value as CalculatorAngle;
  };
  return {
    kind: graph.kind,
    angle: graph.angle,
    lines: () => graph.lines().map((line) => ({ id: line.id, text: line.text })),
    addLine: (text) => {
      current();
      return graph.addLine(lineText(text));
    },
    setLine: (id, text) => {
      current();
      graph.setLine(knownLine(id), lineText(text));
    },
    removeLine: (id) => {
      current();
      graph.removeLine(knownLine(id));
    },
    panel: (element, options) => {
      current();
      if (
        typeof options !== "object" ||
        options === null ||
        typeof options.angle !== "function" ||
        typeof options.editLine !== "function" ||
        typeof options.changed !== "function"
      )
        invalid("Invalid graph panel");
      const panel = graph.panel(element, {
        // A plugin answer the host cannot use draws in radians, as a stored graph does.
        angle: () => {
          const value = session.guard(options.angle)();
          return ANGLES.includes(value as CalculatorAngle) ? (value as CalculatorAngle) : "rad";
        },
        editLine: (id) => session.guard(options.editLine)(id),
        changed: () => session.guard(options.changed)(),
      });
      // Released with the view binding at the latest: the plugin stopping drops it.
      const owned = view.resources.add({ dispose: () => panel.dispose() });
      return { paint: () => panel.paint(), dispose: () => owned.dispose() };
    },
    commit: (value) => {
      current();
      return graph.commit(angle(value));
    },
    popOut: () => {
      current();
      if (!graph.popOut)
        throw new PluginHostError("Unsupported", session.pluginId, "A page graph has no window");
      graph.popOut();
    },
  };
}

/** The `calculator` capability provider, for the plugin host. */
export function calculatorProvider(
  ports: CalculatorPorts,
  editors: CalculatorEditorRegistry,
): (session: PluginSession) => CalculatorService {
  return (session) => {
    const invalid = (message: string): never => {
      throw new PluginHostError("InvalidInput", session.pluginId, message);
    };
    const check = (view: ViewContext): void => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      if (!ports.ready(view.id))
        throw new PluginHostError("Unsupported", session.pluginId, "No notebook in this view");
    };
    const text = (value: unknown, allowEmpty = false): string => {
      if (
        typeof value !== "string" ||
        (!allowEmpty && !value.trim()) ||
        value.length > MAX_CALCULATOR_TEXT
      )
        invalid("Invalid calculator text");
      return value as string;
    };
    const base = (value: unknown): CalculatorBase => {
      if (!BASES.includes(value as CalculatorBase)) invalid("Invalid number base");
      return value as CalculatorBase;
    };
    return {
      notebook: (view) => {
        check(view);
        return ports.notebook(view.id);
      },
      onSettingsChanged: (view, listener) => {
        check(view);
        if (typeof listener !== "function") invalid("Invalid listener");
        const stop = ports.watchSettings(view.id, () => session.guard(listener)());
        return view.resources.add({ dispose: stop });
      },
      insertScreen: (view, expression, answer, numberBase) => {
        check(view);
        return ports.insertScreen(
          view.id,
          expression === null ? null : text(expression, true),
          text(answer),
          base(numberBase),
        );
      },
      insertText: (view, value) => {
        check(view);
        return ports.insertText(view.id, text(value));
      },
      drawMath: (element, value, options = {}) => {
        if (typeof options !== "object" || options === null) return invalid("Invalid options");
        const laid = ports.drawMath(element, text(value, true), {
          base: options.base === undefined ? 10 : base(options.base),
          graph: options.graph === true,
          relations: options.relations === true,
        });
        return laid ? { ending: laid.ending } : null;
      },
      graph: (view) => {
        check(view);
        return checkedGraph(session, view, ports.graph(view.id));
      },
      graphEditor: (editor: CalculatorGraphEditor): Disposable => {
        if (
          typeof editor !== "object" ||
          editor === null ||
          typeof editor.editLine !== "function" ||
          typeof editor.editGraph !== "function"
        )
          invalid("Invalid graph editor");
        const taken = (): void => {
          if (editors.has())
            throw new PluginHostError(
              "DuplicateContribution",
              session.pluginId,
              "Another plugin already edits graphs",
            );
        };
        taken();
        return session.contribute(() => {
          taken();
          return { dispose: editors.add({ pluginId: session.pluginId, session, editor }) };
        });
      },
    };
  };
}
