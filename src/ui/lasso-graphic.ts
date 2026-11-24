import type { SelectionMode } from "../sdk";

const SVG_NS = "http://www.w3.org/2000/svg";

export function lassoGraphic(document: Document, mode: SelectionMode, size = 30): SVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 32 32");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  if (mode !== "single") svg.setAttribute("stroke-dasharray", "4 3.2");
  const shape = document.createElementNS(SVG_NS, mode === "rect" ? "rect" : "path");
  if (mode === "single") {
    shape.setAttribute("d", "M8 4 24 18l-7 1 4 7-4 2-4-7-5 5z");
    shape.setAttribute("fill", "currentColor");
    shape.setAttribute("fill-opacity", "0.18");
  } else if (mode === "lines") {
    shape.setAttribute("d", "M14 7h13v12h-9v6H5V13h9z");
    shape.setAttribute("fill", "currentColor");
    shape.setAttribute("fill-opacity", "0.25");
  } else if (mode === "rect") {
    for (const [key, value] of Object.entries({
      x: "5",
      y: "5",
      width: "22",
      height: "22",
      rx: "4",
    })) {
      shape.setAttribute(key, value);
    }
  } else {
    shape.setAttribute("d", "M8 7c5-4 14-3 18 1s2 9-2 12-3 6-8 6-11-4-11-9 0-7 3-10z");
    shape.setAttribute("fill", "currentColor");
    shape.setAttribute("fill-opacity", "0.25");
  }
  svg.append(shape);
  return svg;
}
