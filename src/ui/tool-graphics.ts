import { STAR_INNER_RATIO, starPoints, type ShapeMode } from "../ink/shape-geometry";
import { sameColor } from "../model/colors";
import { formatMm } from "../model/units";
import { SWOOSH_HEIGHT, SWOOSH_WIDTH, sampleStroke, swoosh } from "../view/pen-glyphs";

const SVG_NS = "http://www.w3.org/2000/svg";

export function shapeGlyph(mode: ShapeMode, document: Document = activeDocument): SVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "22");
  svg.setAttribute("height", "22");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.6");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("stroke-linecap", "round");
  const add = (tag: string, attrs: Record<string, string>): void => {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    svg.append(el);
  };
  const shapes: Record<ShapeMode, () => void> = {
    auto: () => {
      add("rect", { x: "8.5", y: "3.5", width: "12", height: "12", rx: "3" });
      add("circle", { cx: "9", cy: "15", r: "5.5" });
    },
    rect: () => add("rect", { x: "4", y: "4", width: "16", height: "16", rx: "1" }),
    ellipse: () => add("circle", { cx: "12", cy: "12", r: "8.5" }),
    triangle: () => add("path", { d: "M12 3.8 20.6 19H3.4Z" }),
    diamond: () => add("path", { d: "M12 3.2 20.8 12 12 20.8 3.2 12Z" }),
    roundrect: () => add("rect", { x: "3.5", y: "5.5", width: "17", height: "13", rx: "5" }),
    star: () => {
      const tips = starPoints(12, 12.9, 9.6, 9.6 * STAR_INNER_RATIO, -Math.PI / 2);
      const d = tips.map(
        (point, index) => `${index ? "L" : "M"}${point.x.toFixed(2)} ${point.y.toFixed(2)}`,
      );
      add("path", { d: `${d.join(" ")}Z` });
    },
    line: () => add("path", { d: "M5 19 19 5" }),
    arrow: () => add("path", { d: "M5 19 19 5M10.5 5H19V13.5" }),
    table: () => {
      add("rect", { x: "3.5", y: "5", width: "17", height: "14", rx: "1.5" });
      add("path", { d: "M3.5 9.7h17M3.5 14.3h17M9.2 5v14M14.8 5v14" });
    },
  };
  shapes[mode]();
  return svg;
}

/** Draw a sample at its screen width, preserving each pen's nib and opacity. */
export function strokePreview(
  parent: HTMLElement,
): (screenWidth: number, color: string, pen: string) => void {
  const strip = parent.createDiv({ cls: "finenotes-x-size-preview" });
  strip.setAttribute("aria-hidden", "true");
  const svg = parent.ownerDocument.createElementNS(SVG_NS, "svg");
  svg.classList.add("finenotes-x-size-preview-stroke");
  const path = parent.ownerDocument.createElementNS(SVG_NS, "path");
  path.setAttribute("stroke-linejoin", "round");
  svg.append(path);
  strip.append(svg);
  return (screenWidth, color, pen) => {
    const width = strip.clientWidth || 240;
    const height = strip.clientHeight || 44;
    const shape = sampleStroke(pen, screenWidth, width, height);
    path.setAttribute("d", shape.d);
    if (shape.strokeWidth === undefined) {
      path.setAttribute("fill", color);
      path.removeAttribute("stroke");
      path.removeAttribute("stroke-width");
    } else {
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", color);
      path.setAttribute("stroke-width", shape.strokeWidth.toFixed(2));
      path.setAttribute("stroke-linecap", shape.cap ?? "round");
    }
    if (shape.opacity === undefined) path.removeAttribute("opacity");
    else path.setAttribute("opacity", String(shape.opacity));
    strip.toggleClass("is-highlighter", pen === "highlighter");
    strip.toggleClass("is-light-ink", sameColor(color, "#ffffff"));
  };
}

export function widthButton(
  parent: HTMLElement,
  width: number,
  pen: string,
  onPick: () => void,
): HTMLButtonElement {
  const button = parent.createEl("button", { cls: "finenotes-x-width" });
  const svg = parent.ownerDocument.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${SWOOSH_WIDTH} ${SWOOSH_HEIGHT}`);
  svg.setAttribute("width", String(SWOOSH_WIDTH));
  svg.setAttribute("height", String(SWOOSH_HEIGHT));
  svg.setAttribute("aria-hidden", "true");
  const shape = swoosh(pen, width);
  const path = parent.ownerDocument.createElementNS(SVG_NS, "path");
  path.setAttribute("d", shape.d);
  if (shape.strokeWidth === undefined) path.setAttribute("fill", "currentColor");
  else {
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", String(shape.strokeWidth));
    path.setAttribute("stroke-linecap", shape.cap ?? "round");
  }
  if (shape.opacity !== undefined) path.setAttribute("opacity", String(shape.opacity));
  svg.append(path);
  button.append(svg);
  button.setAttribute("aria-label", `Width ${formatMm(width)}`);
  button.setAttribute("title", formatMm(width));
  button.addEventListener("click", onPick);
  return button;
}
