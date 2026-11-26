/**
 * Export pages as a PDF. PDF backdrops retain their original text/vector
 * content with transparent annotation overlays. Other pages use the painter the
 * sidebar thumbnails use — paper and ruling, PDF slide, pictures, text boxes
 * and ink, exactly as the reader sees them — encoded as JPEG, and wrapped by
 * the dependency-free writer in `src/export/pdf-writer.ts`.
 *
 * Pages render one at a time and each canvas is released before the next,
 * so a long notebook never holds more than one page raster: an iPad's web
 * view is killed, not slowed, when it runs out of canvas memory.
 *
 * DOM (canvas) but no Obsidian imports.
 */

import { annotationLayers } from "../export/annotation-layers";
import { type PdfAnnotationRaster, PdfComposer } from "../export/pdf-composer";
import type { PaperTheme } from "../canvas/backdrop";
import { renderPageThumbnail, type PageDecorationLists } from "../canvas/renderer";
import type { RenderTarget } from "../sdk/types";
import type { PageTexts } from "../model/furniture";
import {
  POINTS_PER_PAGE_PX,
  PdfImageWriter,
  type PdfImagePage,
  buildImagePdf,
  exportPixelScale,
} from "../export/pdf-writer";
import type { Page } from "../model/document";
import { VaultBackdropRenderer } from "./backdrop-renderer";
import type { VaultImageCache } from "./image-cache";
import { releaseCanvas } from "./image-import";
import type { PdfBackdropCache } from "./pdf-backdrop";

/** JPEG quality: ink edges stay clean, a PDF slide stays small. */
const JPEG_QUALITY = 0.9;

export interface PdfExportSources {
  /** Read the original PDF bytes without modifying the source. */
  readPdf?: (path: string) => Promise<ArrayBuffer>;
  /** PDF backdrops' raster cache, shared with the view; `null` paints them as missing. */
  pdf: PdfBackdropCache | null;
  /** Placed pictures; `null` leaves them out. */
  images: VaultImageCache | null;
  paper: PaperTheme;
  usePressure: boolean;
  highlighterAlpha: number;
  /** A page's header and page number, when the notebook has them. */
  furniture?: (page: Page) => PageTexts;
  /** A target's checked decorations; export callers capture these before writing. */
  decorations?: (page: Page, target: RenderTarget) => PageDecorationLists;
}

export interface PdfExportOptions {
  title: string;
  /** Called before each page renders: `done` pages of `total` are finished. */
  onProgress?: (done: number, total: number) => void;
  /** Checked between pages; when it returns true the export stops with an `AbortError`. */
  cancelled?: () => boolean;
}

/** Render `pages` in order and return the PDF's bytes. */
export async function exportPagesToPdf(
  pages: readonly Page[],
  sources: PdfExportSources,
  options: PdfExportOptions,
): Promise<Uint8Array> {
  const out: PdfImagePage[] = [];
  const decorations = pages.map((page) => sources.decorations?.(page, "export"));
  const hasPdf = pages.some((page) => page.backdrop.kind === "pdf");
  if (hasPdf && !sources.readPdf) throw new Error("PDF source reader unavailable");
  const composer = hasPdf ? await PdfComposer.create(options.title, sources.readPdf!) : null;
  for (const [i, page] of pages.entries()) {
    if (options.cancelled?.()) throw new DOMException("Export cancelled", "AbortError");
    options.onProgress?.(i, pages.length);
    // Let the dialog paint its progress before the next page blocks the thread.
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    if (composer && page.backdrop.kind === "pdf") {
      await composer.addPdf(page, () =>
        renderAnnotationLayers(page, sources, options, decorations[i]),
      );
    } else {
      const rendered = await renderPageJpeg(page, sources, decorations[i]);
      if (composer) await composer.addImage(rendered);
      else out.push(rendered);
    }
  }
  if (options.cancelled?.()) throw new DOMException("Export cancelled", "AbortError");
  options.onProgress?.(pages.length, pages.length);
  if (composer) return composer.save();
  return buildImagePdf(out, { title: options.title, created: new Date() });
}

/**
 * Render ordinary pages into a PDF sink one page at a time. The caller can
 * append each chunk to a vault file, so encoded pages do not accumulate in
 * JavaScript memory. PDF backdrops use {@link exportPagesToPdf} instead to
 * preserve their source vectors.
 */
export async function writePagesToPdf(
  pages: readonly Page[],
  sources: PdfExportSources,
  options: PdfExportOptions,
  write: (chunk: Uint8Array) => Promise<void>,
): Promise<void> {
  if (pages.some((page) => page.backdrop.kind === "pdf")) {
    throw new Error("PDF backdrops require the PDF composer");
  }
  const decorations = pages.map((page) => sources.decorations?.(page, "export"));
  const writer = new PdfImageWriter(pages.length, {
    title: options.title,
    created: new Date(),
  });
  await write(joinChunks(writer.start()));
  for (const [i, page] of pages.entries()) {
    if (options.cancelled?.()) throw new DOMException("Export cancelled", "AbortError");
    options.onProgress?.(i, pages.length);
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    await write(joinChunks(writer.addPage(await renderPageJpeg(page, sources, decorations[i]))));
  }
  if (options.cancelled?.()) throw new DOMException("Export cancelled", "AbortError");
  options.onProgress?.(pages.length, pages.length);
  await write(joinChunks(writer.finish()));
}

/** Join one page's PDF syntax and JPEG while only that page is resident. */
function joinChunks(chunks: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(chunks.reduce((total, chunk) => total + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}

/** One page as a JPEG, sized for print, with its size in points. */
export async function renderPageJpeg(
  page: Page,
  sources: PdfExportSources,
  decorations = sources.decorations?.(page, "export"),
): Promise<PdfImagePage> {
  const { width, height } = page.geometry;
  const scale = exportPixelScale(width, height);
  if (scale === 0) throw new Error("A page has no size");

  const painter = await preparePage(page, sources, scale);

  // Offscreen: never inserted into a DOM, so the main-window createEl is right
  // even when the view lives in a popout window.
  const canvas = createEl("canvas");
  try {
    renderPageThumbnail(canvas, page, painter, width * scale, 1, {
      usePressure: sources.usePressure,
      highlighterAlpha: sources.highlighterAlpha,
      paper: sources.paper,
      ...(sources.images ? { images: sources.images } : {}),
      ...(sources.furniture ? { furniture: sources.furniture(page) } : {}),
      decorations,
    });
    const jpeg = await canvasToJpeg(canvas);
    return {
      jpeg,
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      widthPt: width * POINTS_PER_PAGE_PX,
      heightPt: height * POINTS_PER_PAGE_PX,
    };
  } finally {
    releaseCanvas(canvas);
  }
}

/**
 * Paint `page` into `canvas` at `cssWidth` CSS px, exactly as it will be
 * exported — for the export dialog's page previews. Resolves once painted.
 */
export async function paintPagePreview(
  canvas: HTMLCanvasElement,
  page: Page,
  sources: PdfExportSources,
  cssWidth: number,
  dpr: number,
  target: RenderTarget = "screen",
): Promise<void> {
  const { width } = page.geometry;
  if (!(width > 0) || !(cssWidth > 0)) return;
  const painter = await preparePage(page, sources, (cssWidth / width) * dpr);
  renderPageThumbnail(canvas, page, painter, cssWidth, dpr, {
    usePressure: sources.usePressure,
    highlighterAlpha: sources.highlighterAlpha,
    paper: sources.paper,
    ...(sources.images ? { images: sources.images } : {}),
    ...(sources.furniture ? { furniture: sources.furniture(page) } : {}),
    decorations: sources.decorations?.(page, target),
  });
}

/**
 * Everything a page needs before a one-shot synchronous paint: a backdrop
 * renderer of its own at `scale` device px per page px (the view's is tuned
 * to the zoom on screen, and changing it would re-rasterise every slide),
 * its PDF slide rasterised, and its pictures decoded — or the paint would
 * show plain paper and stand-in boxes.
 */
async function preparePage(
  page: Page,
  sources: PdfExportSources,
  scale: number,
): Promise<VaultBackdropRenderer> {
  const painter = new VaultBackdropRenderer(sources.pdf);
  painter.theme = sources.paper;
  painter.setDeviceScale(scale);
  if (page.backdrop.kind === "pdf") {
    // Warm the raster cache; the synchronous paint then finds it.
    const scratch = createEl("canvas");
    scratch.width = scratch.height = 1;
    const ctx = scratch.getContext("2d");
    if (ctx) {
      try {
        await painter.draw(ctx, page.backdrop, page.geometry);
      } catch {
        // A missing PDF paints its own "missing source" page.
      }
    }
    releaseCanvas(scratch);
  }
  if (sources.images && page.images.length > 0) {
    await sources.images.prepare(page.images, scale);
  }
  return painter;
}

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("The page could not be encoded — it may be too large"));
          return;
        }
        blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer)), reject);
      },
      "image/jpeg",
      JPEG_QUALITY,
    );
  });
}

/** Transparent ink/text/pictures only; source PDF content is composed separately. */
async function renderAnnotationPng(
  page: Page,
  sources: PdfExportSources,
  decorations?: PageDecorationLists,
): Promise<Uint8Array> {
  const scale = exportPixelScale(page.geometry.width, page.geometry.height);
  if (!scale) throw new Error("A page has no size");
  if (sources.images) await sources.images.prepare(page.images, scale);
  const canvas = createEl("canvas");
  try {
    renderPageThumbnail(canvas, page, { paint: () => undefined }, page.geometry.width * scale, 1, {
      transparent: true,
      usePressure: sources.usePressure,
      highlighterAlpha: sources.highlighterAlpha,
      ...(sources.images ? { images: sources.images } : {}),
      ...(sources.furniture ? { furniture: sources.furniture(page) } : {}),
      decorations,
    });
    return await new Promise<Uint8Array>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error("PDF annotations could not be encoded"));
          return;
        }
        blob.arrayBuffer().then((bytes) => resolve(new Uint8Array(bytes)), reject);
      }, "image/png");
    });
  } finally {
    releaseCanvas(canvas);
  }
}

/** Encode and release one layer at a time, preserving highlighter blending and stroke order. */
async function* renderAnnotationLayers(
  page: Page,
  sources: PdfExportSources,
  options: PdfExportOptions,
  decorations?: PageDecorationLists,
): AsyncGenerator<PdfAnnotationRaster> {
  const emptyPage: Page = {
    ...page,
    images: [],
    textBoxes: [],
    strokes: [],
    tables: [],
    graphs: [],
    tasks: [],
  };
  if (decorations?.paperFurniture.length) {
    yield {
      png: await renderAnnotationPng(emptyPage, sources, {
        paperFurniture: decorations.paperFurniture,
        aboveContent: [],
      }),
    };
  }
  for (const layer of annotationLayers(page)) {
    if (options.cancelled?.()) throw new DOMException("Export cancelled", "AbortError");
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    yield { png: await renderAnnotationPng(layer.page, sources), multiply: layer.multiply };
  }
  if (decorations?.aboveContent.length) {
    yield {
      png: await renderAnnotationPng(emptyPage, sources, {
        paperFurniture: [],
        aboveContent: decorations.aboveContent,
      }),
    };
  }
}
