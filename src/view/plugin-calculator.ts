/**
 * The notebook view's side of the `calculator` capability's graphs
 * (`plugin-host/calculator.ts`): a {@link GraphState} — the notebook's own
 * graph, shared with the graph window, or a page's graph being edited —
 * as the handle the host checks and gives the calculator plugin.
 *
 * The plugin changes lines only through this, so every panel showing the
 * graph (the calculator's graph pane, the graph window) hears of it.
 */

import type { AngleMode } from "../sdk/calculator-engine/calculator";
import type { GraphSpec } from "../model/graph";
import { MAX_LINES, newLineId, normalizeGraphSpec } from "../model/graph-lines";
import type { HostCalculatorGraph } from "../plugin-host/calculator";
import { GraphPanel, type GraphState, graphChanged } from "./calculator-graph";
import { drawGraphMath } from "./math-box";

export interface CalculatorGraphOptions {
  kind: "notebook" | "page";
  /** A page graph's own angle; null for the notebook's graph. */
  angle: AngleMode | null;
  /** Insert graph (notebook) or Update graph (page): one undo step; false when refused. */
  commit: (spec: GraphSpec) => boolean;
  /** Pop the notebook's graph out into the graph window; absent for a page graph. */
  popOut?: () => void;
}

/** `state` as the calculator plugin's graph. */
export function calculatorGraph(
  state: GraphState,
  options: CalculatorGraphOptions,
): HostCalculatorGraph {
  const lines = (): NonNullable<GraphSpec["lines"]> => {
    const spec = state.spec;
    if (!spec.lines) spec.lines = [];
    return spec.lines;
  };
  const changed = (): void => {
    state.spec.expressions = lines().map((line) => line.text);
    graphChanged(state);
  };
  return {
    kind: options.kind,
    angle: options.angle,
    lines: () => lines().map((line) => ({ id: line.id, text: line.text })),
    addLine: (text) => {
      const current = lines();
      if (current.length >= MAX_LINES || current.some((line) => line.text === text)) return false;
      current.push({ id: newLineId(current), text });
      changed();
      return true;
    },
    setLine: (id, text) => {
      const line = lines().find((candidate) => candidate.id === id);
      if (!line) return;
      line.text = text;
      changed();
    },
    removeLine: (id) => {
      const current = lines();
      const index = current.findIndex((line) => line.id === id);
      if (index < 0) return;
      current.splice(index, 1);
      changed();
    },
    panel: (element, host) => {
      const panel = new GraphPanel(element, state, { ...host, drawMath: drawGraphMath });
      return { paint: () => panel.paintNow(), dispose: () => panel.destroy() };
    },
    commit: (angle) => {
      const spec = normalizeGraphSpec({ ...state.spec, angle });
      if ((spec.lines ?? []).length === 0) return false;
      return options.commit(spec);
    },
    popOut: options.popOut,
  };
}
