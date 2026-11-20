/**
 * The paint layer of one notebook view for SDK plugins: a canvas over the
 * ink and under the text boxes that draws the plugins' decorations (on every
 * page on screen) and overlays (in viewport px), and hands a press to the
 * overlay that claims it before the page sees it.
 *
 * Costs nothing while no plugin paints in the view: no drawing, and the
 * press check returns at once.
 */

import type { LayerRegistry } from "../plugin-host/layers";
import type { PaintPrimitive, ViewHandle, ViewportFrame } from "../sdk/types";

/** Where the pages are, as the surface knows it. All lengths in CSS px. */
export interface LayerGeometry {
  width: number;
  height: number;
  pxPerMm: number;
  /** The pages on screen, with their top-left corner relative to the surface. */
  pages: ReadonlyArray<{
    index: number;
    count: number;
    widthMm: number;
    heightMm: number;
    left: number;
    top: number;
  }>;
}

export class PluginLayer {
  private frameRequest = 0;
  private painted = false;
  private fontFamily = "sans-serif";
  /** Ends the press an overlay holds, if any. */
  private releasePress: (() => void) | null = null;
  private readonly unsubscribe: () => void;

  /** Made on the first paint: a view no plugin paints in gets no extra layer. */
  private canvas: HTMLCanvasElement | null = null;

  constructor(
    private readonly createCanvas: () => HTMLCanvasElement,
    private readonly surfaceEl: HTMLElement,
    private readonly registry: LayerRegistry,
    private readonly view: ViewHandle,
    private readonly geometry: () => LayerGeometry | null,
  ) {
    this.unsubscribe = registry.subscribe(view, () => this.schedule());
    // Capture phase on the surface: runs before the page's own input handlers.
    surfaceEl.addEventListener("pointerdown", this.onPointerDown, { capture: true });
    const family = surfaceEl.win?.getComputedStyle(surfaceEl).fontFamily;
    if (family) this.fontFamily = family;
    // Plugins may have painted into the view before it had a layer.
    this.schedule();
  }

  /** Repaint on the next frame (the view scrolled, zoomed or resized). */
  schedule(): void {
    if (this.frameRequest) return;
    if (!this.painted && this.registry.isEmpty(this.view)) return;
    this.frameRequest = window.requestAnimationFrame(() => {
      this.frameRequest = 0;
      this.paint();
    });
  }

  destroy(): void {
    this.releasePress?.();
    if (this.frameRequest) window.cancelAnimationFrame(this.frameRequest);
    this.frameRequest = 0;
    this.unsubscribe();
    this.surfaceEl.removeEventListener("pointerdown", this.onPointerDown, { capture: true });
    this.canvas?.remove();
    this.canvas = null;
  }

  private paint(): void {
    const geometry = this.geometry();
    if (!geometry) return;
    this.canvas ??= this.createCanvas();
    const canvas = this.canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(geometry.width * dpr);
    const height = Math.round(geometry.height * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    this.painted = !this.registry.isEmpty(this.view);
    if (!this.painted) return;

    const scale = geometry.pxPerMm;
    for (const page of geometry.pages) {
      const primitives = this.registry.pagePrimitives(this.view, page);
      if (primitives.length === 0) continue;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(page.left, page.top);
      // Clipped to the sheet: a decoration never spills onto the desk or the next page.
      ctx.beginPath();
      ctx.rect(0, 0, page.widthMm * scale, page.heightMm * scale);
      ctx.clip();
      ctx.scale(scale, scale);
      for (const primitive of primitives) this.draw(ctx, primitive);
      ctx.restore();
    }
    const overlays = this.registry.overlayPrimitives(this.view, this.frameOf(geometry));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    for (const primitive of overlays) this.draw(ctx, primitive);
  }

  private draw(ctx: CanvasRenderingContext2D, primitive: PaintPrimitive): void {
    ctx.save();
    ctx.globalAlpha = clamp01(primitive.opacity ?? 1);
    if (primitive.kind === "path") {
      ctx.beginPath();
      const [first, ...rest] = primitive.points;
      ctx.moveTo(first.x, first.y);
      for (const point of rest) ctx.lineTo(point.x, point.y);
      if (primitive.closed) ctx.closePath();
      if (primitive.fill) {
        ctx.fillStyle = primitive.fill;
        ctx.fill();
      }
      if (primitive.stroke) {
        ctx.strokeStyle = primitive.stroke;
        ctx.lineWidth = primitive.lineWidth ?? 1;
        ctx.stroke();
      }
    } else {
      ctx.translate(primitive.at.x, primitive.at.y);
      ctx.rotate(((primitive.rotationDeg ?? 0) * Math.PI) / 180);
      ctx.font = `${primitive.fontSize}px ${this.fontFamily}`;
      ctx.fillStyle = primitive.color;
      ctx.textAlign =
        primitive.align === "start" ? "left" : primitive.align === "end" ? "right" : "center";
      ctx.textBaseline = "middle";
      ctx.fillText(primitive.text, 0, 0);
    }
    ctx.restore();
  }

  private frameOf(geometry: LayerGeometry): ViewportFrame {
    return { width: geometry.width, height: geometry.height, pxPerMm: geometry.pxPerMm };
  }

  /** A press an overlay claims never reaches the page: no ink, no scroll, no selection. */
  private readonly onPointerDown = (event: PointerEvent): void => {
    if (this.registry.isEmpty(this.view)) return;
    const geometry = this.geometry();
    if (!geometry) return;
    const box = this.surfaceEl.getBoundingClientRect();
    const at = (e: PointerEvent) => ({ x: e.clientX - box.left, y: e.clientY - box.top });
    const press = this.registry.press(this.view, at(event), this.frameOf(geometry));
    if (!press) return;
    event.stopPropagation();
    event.preventDefault();
    const pointerId = event.pointerId;
    const win = this.surfaceEl.win ?? window;
    const follow = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      e.stopPropagation();
      press.move(at(e));
    };
    const release = () => {
      this.releasePress = null;
      win.removeEventListener("pointermove", follow, true);
      win.removeEventListener("pointerup", finish, true);
      win.removeEventListener("pointercancel", finish, true);
      press.end();
    };
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== pointerId) return;
      e.stopPropagation();
      release();
    };
    this.releasePress?.();
    this.releasePress = release;
    win.addEventListener("pointermove", follow, true);
    win.addEventListener("pointerup", finish, true);
    win.addEventListener("pointercancel", finish, true);
  };
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}
