import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PDFDocument,
  type PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
  type PDFArray,
} from "pdf-lib";
import { blankPage, type Stroke } from "../../src/model/document";
import { LIGHT_PAPER } from "../../src/canvas/backdrop";

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../src/canvas/renderer", () => ({
  renderPageThumbnail: vi.fn((canvas: HTMLCanvasElement) => {
    canvas.width = 8;
    canvas.height = 8;
  }),
}));
const { renderPageThumbnail } = await import("../../src/canvas/renderer");
const { exportPagesToPdf, paintPagePreview, writePagesToPdf } =
  await import("../../src/view/pdf-export");
const jpg = readFileSync(new URL("../export/fixtures/white.jpg", import.meta.url));
const png = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNgAAIAAAUAAarVyFEAAAAASUVORK5CYII=",
    "base64",
  ),
);
const sources = {
  pdf: null,
  images: null,
  paper: LIGHT_PAPER,
  usePressure: false,
  highlighterAlpha: 0.3,
};
const pdfPage = () => ({
  ...blankPage("p1"),
  backdrop: { kind: "pdf" as const, path: "Lecture.pdf", page: 0 },
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("createEl", () => ({
    width: 0,
    height: 0,
    toBlob: (callback: (blob: Blob) => void, mime: string) =>
      callback(new Blob([mime === "image/png" ? png : jpg], { type: mime })),
  }));
});
afterEach(() => vi.unstubAllGlobals());
async function source() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  doc.addPage([600, 800]).drawText("Original PDF text", { font });
  return (await doc.save()).slice().buffer as ArrayBuffer;
}
describe("existing PDF export integration", () => {
  it("composes PDF source with annotation layers alongside ordinary pages", async () => {
    const page = pdfPage();
    page.textBoxes.push({
      id: "t1",
      x: 10,
      y: 10,
      w: 200,
      text: "Notebook text",
      fontSize: 16,
      color: "#000",
    });
    page.strokes = [
      { id: "s1", tool: "highlighter", color: "#ff0", size: 10, pts: [0, 0, 0.5, 50, 50, 0.5] },
      { id: "s2", tool: "pen", color: "#000", size: 3, pts: [0, 0, 0.5, 50, 50, 0.5] },
    ] as Stroke[];
    const readPdf = vi.fn(source);
    const onProgress = vi.fn();
    const bytes = await exportPagesToPdf(
      [page, blankPage("p2")],
      { ...sources, readPdf },
      { title: "Notebook", onProgress },
    );
    const result = await PDFDocument.load(bytes);
    expect(result.getPageCount()).toBe(2);
    expect(readPdf).toHaveBeenCalledWith("Lecture.pdf");
    expect(onProgress.mock.calls).toEqual([
      [0, 2],
      [1, 2],
      [2, 2],
    ]);
    expect(
      vi.mocked(renderPageThumbnail).mock.calls.map((call) => call[5].transparent ?? false),
    ).toEqual([true, true, true, false]);
    expect(
      vi
        .mocked(renderPageThumbnail)
        .mock.calls.map((call) => call[1].strokes.map((stroke) => stroke.id)),
    ).toEqual([[], ["s1"], ["s2"], []]);
  });
  it("keeps an unannotated PDF page entirely vector without rasterizing its backdrop", async () => {
    const bytes = await exportPagesToPdf(
      [pdfPage()],
      { ...sources, readPdf: source },
      { title: "PDF" },
    );
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
    expect(renderPageThumbnail).not.toHaveBeenCalled();
  });
  it("retains the existing ordinary-page export without needing source PDF access", async () => {
    const bytes = await exportPagesToPdf([blankPage("p1")], sources, { title: "Plain" });
    expect(Buffer.from(bytes.subarray(0, 8)).toString()).toBe("%PDF-1.4");
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(1);
  });
  it("captures decorations before streaming and paints them on ordinary pages", async () => {
    const mark = {
      kind: "text" as const,
      at: { x: 10, y: 20 },
      text: "DRAFT",
      fontSize: 12,
      color: "#123456",
    };
    const decorations = vi.fn(() => ({ paperFurniture: [], aboveContent: [mark] }));
    const chunks: Uint8Array[] = [];
    await writePagesToPdf(
      [blankPage("p1")],
      { ...sources, decorations },
      { title: "Marked" },
      async (chunk) => {
        chunks.push(chunk);
      },
    );
    expect(decorations).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: "p1" }),
      "export",
    );
    expect(vi.mocked(renderPageThumbnail).mock.calls[0][5].decorations?.aboveContent).toEqual([
      mark,
    ]);
    expect(chunks.length).toBeGreaterThan(0);
  });
  it("uses the export target for an image preview when requested", async () => {
    const decorations = vi.fn(() => ({ paperFurniture: [], aboveContent: [] }));
    await paintPagePreview(
      createEl("canvas"),
      blankPage("p1"),
      { ...sources, decorations },
      200,
      1,
      "export",
    );
    expect(decorations).toHaveBeenCalledWith(expect.objectContaining({ id: "p1" }), "export");
    expect(vi.mocked(renderPageThumbnail).mock.calls[0][5].decorations).toEqual({
      paperFurniture: [],
      aboveContent: [],
    });
  });
  it("composes decorations above PDF source vectors and fails before publication", async () => {
    const mark = {
      kind: "text" as const,
      at: { x: 10, y: 20 },
      text: "DRAFT",
      fontSize: 12,
      color: "#123456",
    };
    const bytes = await exportPagesToPdf(
      [pdfPage()],
      {
        ...sources,
        readPdf: source,
        decorations: () => ({ paperFurniture: [mark], aboveContent: [mark] }),
      },
      { title: "Marked vector" },
    );
    const output = await PDFDocument.load(bytes);
    const contents = output.getPage(0).node.Contents() as PDFArray;
    const stream = output.context.lookup(contents.asArray()[0]) as PDFRawStream;
    const operators = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");
    expect(operators.indexOf("/EmbeddedPdfPage")).toBeGreaterThanOrEqual(0);
    expect(operators.indexOf("/Image")).toBeGreaterThan(operators.indexOf("/EmbeddedPdfPage"));
    expect(operators.match(/\/Image[^\s]* Do/g)).toHaveLength(2);
    expect(vi.mocked(renderPageThumbnail).mock.calls.map((call) => call[5].decorations)).toEqual([
      { paperFurniture: [mark], aboveContent: [] },
      { paperFurniture: [], aboveContent: [mark] },
    ]);
    const write = vi.fn();
    await expect(
      writePagesToPdf(
        [blankPage("p1")],
        {
          ...sources,
          decorations: () => {
            throw new Error("Decoration failed");
          },
        },
        { title: "Failed" },
        write,
      ),
    ).rejects.toThrow("Decoration failed");
    expect(write).not.toHaveBeenCalled();
  });
  it("streams a 200-page ordinary notebook as independently writable chunks", async () => {
    const chunks: Uint8Array[] = [];
    const pages = Array.from({ length: 200 }, (_, index) => blankPage(`p${index + 1}`));
    await writePagesToPdf(pages, sources, { title: "Long notebook" }, async (chunk) => {
      chunks.push(chunk);
    });

    expect(chunks).toHaveLength(202);
    const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let at = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, at);
      at += chunk.length;
    }
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(200);
  });
  it("stops on missing PDF sources rather than exporting a placeholder", async () => {
    await expect(
      exportPagesToPdf(
        [pdfPage()],
        {
          ...sources,
          readPdf: async () => {
            throw new Error("Missing PDF source");
          },
        },
        { title: "Missing" },
      ),
    ).rejects.toThrow("Missing PDF source");
    expect(renderPageThumbnail).not.toHaveBeenCalled();
  });
  it("honors cancellation before rendering and checks after the final page", async () => {
    await expect(
      exportPagesToPdf(
        [pdfPage()],
        { ...sources, readPdf: source },
        { title: "Stop", cancelled: () => true },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    let cancelled = false;
    vi.mocked(renderPageThumbnail).mockImplementationOnce((canvas) => {
      canvas.width = canvas.height = 8;
      cancelled = true;
    });
    await expect(
      exportPagesToPdf([blankPage("p1")], sources, { title: "Stop", cancelled: () => cancelled }),
    ).rejects.toMatchObject({ name: "AbortError" });
  });
});
