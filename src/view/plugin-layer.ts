/**
 * The paint layer of one notebook view for SDK plugins: page furniture below
 * the text, above-content decorations and overlays above it, and a press to the
 * overlay that claims it before the page sees it.
 *
 * Costs nothing while no plugin paints in the view: no drawing, and the
 * press check returns at once.
 */

import type { LayerRegistry } from "../plugin-host/layers";
import { paintPluginPrimitives } from "../canvas/plugin-primitives";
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

  /** Made only when that placement has something to paint. */
  private furnitureCanvas: HTMLCanvasElement | null = null;
  private aboveCanvas: HTMLCanvasElement | null = null;

  constructor(
    private readonly createCanvas: (aboveContent: boolean) => HTMLCanvasElement,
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
    this.furnitureCanvas?.remove();
    this.aboveCanvas?.remove();
    this.furnitureCanvas = this.aboveCanvas = null;
  }

  private paint(): void {
    const geometry = this.geometry();
    if (!geometry) return;
    this.painted = !this.registry.isEmpty(this.view);
    const furniture = geometry.pages.map((page) =>
      this.registry.pagePrimitives(this.view, page, "screen", "paper-furniture"),
    );
    const above = geometry.pages.map((page) =>
      this.registry.pagePrimitives(this.view, page, "screen", "above-content"),
    );
    const overlays = this.registry.overlayPrimitives(this.view, this.frameOf(geometry));
    if (furniture.some((items) => items.length) || this.furnitureCanvas) {
      this.furnitureCanvas ??= this.createCanvas(false);
      this.paintCanvas(this.furnitureCanvas, geometry, furniture, []);
    }
    if (above.some((items) => items.length) || overlays.length || this.aboveCanvas) {
      this.aboveCanvas ??= this.createCanvas(true);
      this.paintCanvas(this.aboveCanvas, geometry, above, overlays);
    }
  }

  private paintCanvas(
    canvas: HTMLCanvasElement,
    geometry: LayerGeometry,
    decorations: readonly (readonly PaintPrimitive[])[],
    overlays: readonly PaintPrimitive[],
  ): void {
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const width = Math.round(geometry.width * dpr);
    const height = Math.round(geometry.height * dpr);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const scale = geometry.pxPerMm;
    for (const [index, page] of geometry.pages.entries()) {
      const primitives = decorations[index] ?? [];
      if (primitives.length === 0) continue;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(page.left, page.top);
      // Clipped to the sheet: a decoration never spills onto the desk or the next page.
      ctx.beginPath();
      ctx.rect(0, 0, page.widthMm * scale, page.heightMm * scale);
      ctx.clip();
      ctx.scale(scale, scale);
      paintPluginPrimitives(ctx, primitives, this.fontFamily);
      ctx.restore();
    }
    if (overlays.length) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      paintPluginPrimitives(ctx, overlays, this.fontFamily);
    }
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
