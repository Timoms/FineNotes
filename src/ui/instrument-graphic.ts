import type { Control } from "../sdk";

type Graphic = Extract<
  Extract<Control, { kind: "choice-cards" }>["choices"][number]["graphic"],
  "ruler" | "triangle" | "protractor"
>;
const SVG_NS = "http://www.w3.org/2000/svg";

/** A calibrated instrument's toolbar preview. */
export function instrumentGraphic(document: Document, kind: Graphic): SVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 48 32");
  svg.setAttribute("width", "44");
  svg.setAttribute("height", "29");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("fill-opacity", "0.13");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linejoin", "round");
  const outline = document.createElementNS(SVG_NS, "path");
  if (kind === "triangle") outline.setAttribute("d", "M3 28h42L45 4zM15 24h22L37 11z");
  else if (kind === "protractor") {
    outline.setAttribute("d", "M3 28a21 21 0 0 1 42 0H3zm10 0a11 11 0 0 1 22 0");
  } else outline.setAttribute("d", "M3 10h42v13H3zM9 10v6m6-6v4m6-4v6m6-6v4m6-4v6m6-6v4");
  svg.append(outline);
  return svg;
}
