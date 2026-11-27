/**
 * Math laid out by `model/calc-display.ts`, drawn as spans (styles.css,
 * `.gob-m-*`). The graph window's line list and the calculator plugin (through
 * the `calculator` capability's `drawMath`) both draw with it.
 */

import { type MathBox, layoutWithEnding } from "../model/calc-display";
import type { NumberBase } from "../sdk/calculator-engine/calculator";

/**
 * Lay `text` out as math into `parent`, read in `base`; null, drawing
 * nothing, when it cannot be read. `ending` is what the layout added at the
 * end (closing boxes) to lay it out.
 */
export function drawMath(
  parent: HTMLElement,
  text: string,
  options: { base: NumberBase; graph: boolean; relations: boolean },
): { ending: string } | null {
  const laid = layoutWithEnding(text, options.base, {
    graph: options.graph,
    relations: options.relations,
  });
  if (!laid) return null;
  renderBox(parent, laid.box);
  return { ending: laid.ending };
}

/** A graph line laid out as math into `parent` (the graph window's list uses it too). */
export function drawGraphMath(parent: HTMLElement, text: string): void {
  const laid = layoutWithEnding(text, 10, { graph: true });
  if (laid) renderBox(parent, laid.box);
  else parent.createSpan({ cls: "finenotes-x-calc-raw", text });
}

/** A {@link MathBox} as spans (styles.css, `.gob-m-*`). */
export function renderBox(parent: HTMLElement, box: MathBox): void {
  switch (box.t) {
    case "row":
      for (const item of box.items) renderBox(parent, item);
      return;
    case "text":
      parent.createSpan({ cls: `gob-m-${box.role}`, text: box.s });
      return;
    case "slot":
      parent
        .createSpan({ cls: box.active ? "gob-m-slot is-active" : "gob-m-slot" })
        .setAttribute("data-slot", String(box.index ?? ""));
      return;
    case "caret":
      parent.createSpan({ cls: "finenotes-x-calc-caret" });
      return;
    case "frac": {
      const frac = parent.createSpan({ cls: "gob-m-frac" });
      renderBox(frac.createSpan({ cls: "gob-m-numer" }), box.num);
      renderBox(frac.createSpan({ cls: "gob-m-denom" }), box.den);
      return;
    }
    case "sup": {
      const sup = parent.createSpan({ cls: "gob-m-pow" });
      renderBox(sup.createSpan({ cls: "gob-m-base" }), box.base);
      renderBox(sup.createSpan({ cls: "gob-m-sup" }), box.exp);
      return;
    }
    case "root": {
      const root = parent.createSpan({ cls: "gob-m-root" });
      if (box.index) renderBox(root.createSpan({ cls: "gob-m-index" }), box.index);
      root.createSpan({ cls: "gob-m-radical", text: "√" });
      renderBox(root.createSpan({ cls: "gob-m-radicand" }), box.body);
      return;
    }
    case "paren":
    case "abs": {
      const [open, close] = box.t === "paren" ? ["(", ")"] : ["|", "|"];
      const group = parent.createSpan({ cls: "gob-m-group" });
      group.createSpan({ cls: "gob-m-fence", text: open });
      renderBox(group.createSpan(), box.body);
      group.createSpan({ cls: "gob-m-fence", text: close });
      return;
    }
    case "bigop": {
      const op = parent.createSpan({ cls: "gob-m-bigop" });
      const limits = op.createSpan({ cls: "gob-m-limits" });
      if (box.hi) renderBox(limits.createSpan({ cls: "gob-m-hi" }), box.hi);
      limits.createSpan({ cls: "gob-m-sym", text: box.sym });
      if (box.lo) renderBox(limits.createSpan({ cls: "gob-m-lo" }), box.lo);
      renderBox(op.createSpan({ cls: "gob-m-body" }), box.body);
      if (box.tail) op.createSpan({ cls: "gob-m-var gob-m-tail", text: box.tail });
      return;
    }
  }
}
