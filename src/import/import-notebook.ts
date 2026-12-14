/**
 * Importing notebooks from other apps: the one entry point the UI calls.
 * Pure — the caller reads the picked files, measures PDFs and saves what
 * comes back.
 *
 * Which converter reads a file is decided from its bytes, never from its
 * name: `.note` is both Notability (a zip) and Supernote (not one), and a
 * backup zip can hold any mix. Accepted:
 *
 * - Goodnotes (`.goodnotes`) and Notability (`.note`): zips.
 * - Noteful (`.noteful`): its own binary format; a backup is a folder of them.
 * - FreeNotes (`.freenotes`): a zip around one `.frnote` folder.
 * - Xournal++ and Xournal (`.xopp`, `.xoj`): gzipped XML, or plain XML.
 * - Saber (`.sbn2`, `.sbn`): BSON or JSON; an `.sba` is a zip around one.
 * - reMarkable: one page (`.rm`), or a whole document (`.rmdoc`, a zip).
 * - Supernote (`.note`): its own binary format.
 * - A zip of any of these: Goodnotes' library backup, a zipped Notability
 *   backup folder, a folder of notebooks someone zipped.
 *
 * (PDFs need pdf.js, so the dialog reads them with `import/pdf.ts` itself.)
 *
 * A backup can be gigabytes, so nothing is unpacked up front: the zip's
 * names are listed first, and each notebook's entries are inflated only when
 * that notebook is converted. With `onResult` a notebook is handed over (and
 * its files released) before the next one is read.
 */

import { unzipSync } from "fflate";
import type {
  ArchiveNotebookFormat,
  NotebookImportBackup,
  SelectArchiveNotebookFormat,
  SelectSingleNotebookFormat,
  SingleNotebookFormat,
} from "../sdk";
import { isFreenotes, readFreenotes } from "./freenotes";
import { isGoodnotes, readGoodnotes } from "./goodnotes";
import { plural, type ImportResult } from "./import-types";
import type { TextBoxElement } from "../model/document";
import { isNotability, notabilityPdfFiles, readNotability, type PdfPageSize } from "./notability";
import { isNoteful, readNoteful } from "./noteful";
import {
  isRemarkableDocument,
  isRemarkableLines,
  readRemarkableDocument,
  readRemarkableLines,
} from "./remarkable";
import { isSaber, isSaberArchive, readSaber, readSaberArchive } from "./saber";
import { isSupernote, readSupernote } from "./supernote";
import { isXournal, readXournal } from "./xournal";
import { TEMPLATE_EXTENSION, isTemplatePackage, readTemplatePackage } from "./template-package";

export type { ImportAttachment, ImportResult, ImportSource } from "./import-types";
export { relinkAttachments } from "./import-types";
export type { PdfPageSize } from "./notability";

/**
 * The file extensions the picker and drag-and-drop accept. Which converter
 * reads a file is decided from its bytes, not from this list.
 */
export const IMPORT_EXTENSIONS: readonly string[] = [
  "goodnotes",
  "note",
  "noteful",
  "zip",
  "pdf",
  "xopp",
  "xoj",
  "sbn2",
  "sbn",
  "sba",
  "rm",
  "rmdoc",
  "freenotes",
  TEMPLATE_EXTENSION,
];

/** Whether a file name has one of {@link IMPORT_EXTENSIONS}. */
export function isImportFileName(name: string): boolean {
  return extensionOf(name) !== null;
}

/** A file name's import extension, lower case, or `null` when it has none of ours. */
function extensionOf(name: string): string | null {
  const leaf = name.split(/[\\/]/).pop() ?? name;
  const dot = leaf.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = leaf.slice(dot + 1).toLowerCase();
  return IMPORT_EXTENSIONS.includes(ext) ? ext : null;
}

const NOT_A_NOTEBOOK = "It is not a notebook FolioWorks can import.";

/** A converter for a file read whole: whether it is one, and how to read it. */
interface SingleFile {
  id: SingleNotebookFormat;
  is: (bytes: Uint8Array) => boolean;
  read: (bytes: Uint8Array, title: string) => ImportResult;
}

/**
 * Formats that are one file, tried before a file is opened as a zip. Order
 * matters only where one format can contain another's signature: Xournal++
 * also saves a zip, which only it recognises, so it goes before the zips.
 */
const SINGLE_FILES: readonly SingleFile[] = [
  { id: "noteful", is: isNoteful, read: readNoteful },
  { id: "xournal", is: isXournal, read: readXournal },
  { id: "supernote", is: isSupernote, read: readSupernote },
  { id: "remarkable", is: isRemarkableLines, read: readRemarkableLines },
  { id: "saber", is: isSaber, read: (bytes, title) => readSaber(bytes, title) },
];

/** A sniffing test that throws is a "no". */
function safely(test: () => boolean): boolean {
  try {
    return test();
  } catch {
    return false;
  }
}

/** One file that could not be imported, and why, in a sentence for the user. */
export interface ImportFailure {
  name: string;
  reason: string;
}

export interface ImportBatch {
  /**
   * Every notebook converted. When the import was given `onResult`, each
   * one's `attachments` are emptied once `onResult` has finished with them.
   */
  results: ImportResult[];
  failures: ImportFailure[];
}

export interface ImportOptions {
  /** Choose the first matching single-file format without receiving its bytes. */
  selectSingle: SelectSingleNotebookFormat;
  /** Choose the archive reader without receiving its entries. */
  selectArchive: SelectArchiveNotebookFormat;
  /** Sequence the notebooks in one backup. */
  visitBackup: (backup: NotebookImportBackup) => Promise<void>;
  /**
   * The page sizes of a PDF (pdf.js, in the plugin). Without it, or when it
   * fails, a Notability note's PDF pages are taken for Letter.
   */
  measurePdf?: (bytes: Uint8Array) => Promise<readonly PdfPageSize[]>;
  /**
   * The first page of a PDF as a PNG (pdf.js, in the plugin), for a PDF
   * placed on a page as a picture. Without it, or when it fails, a note on
   * the page says where the PDF went, and the PDF is saved all the same.
   */
  rasterizePdf?: (bytes: Uint8Array) => Promise<Uint8Array>;
  /**
   * Called with each notebook as soon as it is converted; the next notebook
   * is read only after it settles. A rejection is reported as a failure of
   * that notebook.
   */
  onResult?: (result: ImportResult) => Promise<void>;
  /** Asked before each notebook: true stops the import there. */
  cancelled?: () => boolean;
}

/** How deep zips inside zips are opened. */
const MAX_NESTING = 2;

type Files = Map<string, Uint8Array>;

const EMPTY = new Uint8Array();

/**
 * Convert every notebook in one picked file. A single notebook gives one
 * result; a backup zip gives one per notebook inside, in name order. Never
 * rejects: what cannot be read is reported in `failures`.
 */
export async function importNotebooks(
  bytes: Uint8Array,
  fileName: string,
  options: ImportOptions,
): Promise<ImportBatch> {
  const batch: ImportBatch = { results: [], failures: [] };
  await fromBytes(bytes, fileName, batch, 0, options);
  if (batch.results.length === 0 && batch.failures.length === 0 && !options.cancelled?.()) {
    batch.failures.push({
      name: fileName,
      reason: "No notebook FolioWorks can import was found in it.",
    });
  }
  return batch;
}

/** One file's bytes: a single-file notebook, or a zip to look into. */
async function fromBytes(
  bytes: Uint8Array,
  fileName: string,
  batch: ImportBatch,
  depth: number,
  options: ImportOptions,
): Promise<void> {
  if (options.cancelled?.()) return;
  const tested = new Map<SingleNotebookFormat, boolean>();
  const matches = (id: SingleNotebookFormat): boolean => {
    if (!tested.has(id)) {
      const candidate = SINGLE_FILES.find((format) => format.id === id);
      tested.set(id, !!candidate && safely(() => candidate.is(bytes)));
    }
    return tested.get(id) === true;
  };
  let single: SingleFile | undefined;
  try {
    const chosen = options.selectSingle(matches);
    if (chosen !== null) {
      single = SINGLE_FILES.find((format) => format.id === chosen);
      if (!single || !matches(chosen)) throw new Error("Invalid import format selection");
    }
  } catch (error) {
    batch.failures.push({ name: fileName, reason: `It could not be read (${errorText(error)}).` });
    return;
  }
  if (options.cancelled?.()) return;
  if (single) {
    let result: ImportResult;
    try {
      result = single.read(bytes, baseName(fileName) || "Imported notebook");
    } catch (e) {
      batch.failures.push({ name: fileName, reason: `It could not be read (${errorText(e)}).` });
      return;
    }
    await deliver(result, batch, options);
    return;
  }
  const names = entryNames(bytes);
  if (!names) {
    batch.failures.push({ name: fileName, reason: NOT_A_NOTEBOOK });
    return;
  }
  await collect(bytes, names, fileName, batch, depth, options);
}

/** A zip's entry names, without inflating anything; null when it is not a zip. */
function entryNames(bytes: Uint8Array): string[] | null {
  const names: string[] = [];
  try {
    unzipSync(bytes, {
      filter: (file) => {
        names.push(file.name);
        return false;
      },
    });
  } catch {
    return null;
  }
  return names;
}

/** The entries `keep` accepts, inflated. */
function readEntries(bytes: Uint8Array, keep: (name: string) => boolean): Files {
  return new Map(Object.entries(unzipSync(bytes, { filter: (file) => keep(file.name) })));
}

async function collect(
  bytes: Uint8Array,
  names: string[],
  fileName: string,
  batch: ImportBatch,
  depth: number,
  options: ImportOptions,
): Promise<void> {
  const read = (keep: (name: string) => boolean): Files => readEntries(bytes, keep);
  if (await importArchive(names, read, fileName, batch, options)) return;
  if (depth >= MAX_NESTING || options.cancelled?.()) return;

  // A backup: notebooks packed inside as files, or as unzipped package folders.
  // PDFs inside a backup need pdf.js; they are left for the dialog's own PDF path.
  const packed = names
    .filter((name) => isImportFileName(name) && extensionOf(name) !== "pdf")
    .sort();
  const folders = packageFolders(names);
  let nextPacked = 0;
  let nextFolder = 0;
  let working = false;
  let active = true;
  const current = (): boolean => active && !options.cancelled?.();
  const backup: NotebookImportBackup = {
    get current() {
      return current();
    },
    packedCount: packed.length,
    folderCount: folders.length,
    importPacked: async (index) => {
      if (!current()) return;
      const name = packed[index];
      if (!name || index !== nextPacked || working)
        throw new Error("The backup entry is unavailable.");
      nextPacked++;
      working = true;
      try {
        let inner: Uint8Array | undefined;
        try {
          inner = readEntries(bytes, (n) => n === name).get(name);
        } catch (e) {
          batch.failures.push({ name, reason: `It could not be read (${errorText(e)}).` });
          return;
        }
        if (inner?.length) await fromBytes(inner, name, batch, depth + 1, options);
      } finally {
        working = false;
      }
    },
    importFolder: async (index) => {
      if (!current()) return;
      const folder = folders[index];
      if (!folder || index !== nextFolder || nextPacked !== packed.length || working)
        throw new Error("The backup folder is unavailable.");
      nextFolder++;
      working = true;
      try {
        const prefix = `${folder}/`;
        const member = (name: string): boolean => name.startsWith(prefix) && !name.endsWith("/");
        const relative = (name: string): string => name.slice(prefix.length);
        const readFolder = (keep: (name: string) => boolean): Files => {
          const entries = readEntries(bytes, (name) => member(name) && keep(relative(name)));
          return new Map([...entries].map(([name, data]) => [relative(name), data]));
        };
        await importArchive(
          names.filter(member).map(relative),
          readFolder,
          folder,
          batch,
          options,
          true,
        );
      } finally {
        working = false;
      }
    },
  };
  try {
    await options.visitBackup(backup);
  } catch (error) {
    batch.failures.push({ name: fileName, reason: `It could not be read (${errorText(error)}).` });
  } finally {
    active = false;
  }
}

/** Let the plugin choose a reader before inflating the selected notebook. */
async function importArchive(
  names: readonly string[],
  read: (keep: (name: string) => boolean) => Files,
  fileName: string,
  batch: ImportBatch,
  options: ImportOptions,
  packageFolder = false,
): Promise<boolean> {
  if (options.cancelled?.()) return true;
  const entries: Files = new Map(names.map((name) => [name, EMPTY]));
  const isContent = (name: string): boolean => name.endsWith(".content");
  const checks: Record<Exclude<ArchiveNotebookFormat, "template">, () => boolean> = {
    goodnotes: () => isGoodnotes(entries),
    freenotes: () => isFreenotes(entries),
    saber: () => isSaberArchive(entries),
    // Only reMarkable needs entry data to identify its format.
    remarkable: () => names.some(isContent) && safely(() => isRemarkableDocument(read(isContent))),
    notability: () => isNotability(entries),
  };
  const tested = new Map<ArchiveNotebookFormat, boolean>();
  let choosing = true;
  const matches = (format: ArchiveNotebookFormat): boolean => {
    if (!choosing || options.cancelled?.()) return false;
    if (!tested.has(format)) {
      const matched =
        format === "template"
          ? isTemplatePackage(entries) &&
            (!packageFolder || (Object.keys(checks) as (keyof typeof checks)[]).some(matches))
          : checks[format]?.() === true;
      tested.set(format, matched);
    }
    return tested.get(format) === true;
  };
  try {
    let selected: ArchiveNotebookFormat | null;
    try {
      selected = options.selectArchive(matches);
      if (options.cancelled?.()) return true;
      if (selected === null) return false;
      if (!matches(selected)) throw new Error("Invalid import archive selection");
    } finally {
      choosing = false;
    }
    await convert(
      selected,
      read(() => true),
      fileName,
      batch,
      options,
    );
  } catch (error) {
    batch.failures.push({ name: fileName, reason: `It could not be read (${errorText(error)}).` });
  }
  return true;
}

/** Convert one notebook's entries and hand the result over. */
async function convert(
  selected: ArchiveNotebookFormat,
  files: Files,
  fileName: string,
  batch: ImportBatch,
  options: ImportOptions,
): Promise<void> {
  const title = baseName(fileName);
  let result: ImportResult;
  try {
    if (selected === "template") {
      result = readTemplatePackage(files, title || "Template");
    } else if (selected === "goodnotes") {
      result = readGoodnotes(files, title);
    } else if (selected === "freenotes") {
      result = readFreenotes(files, title || "Imported notebook");
    } else if (selected === "saber") {
      result = readSaberArchive(files, title || "Imported notebook");
    } else if (selected === "remarkable") {
      result = readRemarkableDocument(files, title || "Imported notebook");
    } else {
      const sizes = new Map<string, readonly PdfPageSize[]>();
      if (options.measurePdf) {
        for (const pdf of notabilityPdfFiles(files)) {
          if (options.cancelled?.()) return;
          try {
            sizes.set(pdf.name, await options.measurePdf(pdf.bytes));
          } catch {
            // Unmeasured: the reader takes its pages for Letter and says so.
          }
        }
      }
      if (options.cancelled?.()) return;
      result = readNotability(files, title, sizes);
    }
  } catch (e) {
    batch.failures.push({ name: fileName, reason: `It could not be read (${errorText(e)}).` });
    return;
  }
  await deliver(result, batch, options);
}

/** Hand one converted notebook over: PDF pictures made images, then `onResult`. */
async function deliver(
  result: ImportResult,
  batch: ImportBatch,
  options: ImportOptions,
): Promise<void> {
  if (options.cancelled?.()) return;
  await picturesFromPdfs(result, options.rasterizePdf);
  if (options.cancelled?.()) return;
  if (options.onResult) {
    try {
      await options.onResult(result);
    } catch (e) {
      batch.failures.push({
        name: result.title,
        reason: `It could not be saved (${errorText(e)}).`,
      });
      return;
    } finally {
      result.attachments = [];
    }
  }
  batch.results.push(result);
}

/** `X.goodnotes/…`, `X.note/…`, `X.rmdoc/…`, `X.sba/…` or `X.frnote/…` folders, in name order. */
function packageFolders(names: string[]): string[] {
  const folders = new Set<string>();
  for (const name of names) {
    const match = /^(.*?\.(?:goodnotes|note|rmdoc|sba|frnote))\/(.+)$/i.exec(name);
    if (match && !match[2].endsWith("/")) folders.add(match[1]);
  }
  return [...folders].sort();
}

/** A file name without folders and without its notebook extension; "" when nothing is left. */
function baseName(fileName: string): string {
  const last = fileName.split(/[\\/]/).pop() ?? fileName;
  const ext = extensionOf(last);
  return (ext ? last.slice(0, -ext.length - 1) : last).trim();
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * Pictures that are PDFs (Goodnotes lets a PDF be placed like a photo) as
 * images: the PDF's first page as a PNG beside it. When that cannot be made,
 * the picture becomes a note on the page naming the PDF, which is saved with
 * the notebook either way, so nothing is lost.
 */
async function picturesFromPdfs(
  result: ImportResult,
  rasterize: ImportOptions["rasterizePdf"],
): Promise<void> {
  const pdfs = new Map(
    result.attachments.filter((a) => a.mime === "application/pdf").map((a) => [a.name, a]),
  );
  const pictures = result.doc.pages.flatMap((page, index) =>
    page.images.filter((image) => pdfs.has(image.path)).map((image) => ({ page, index, image })),
  );
  if (pictures.length === 0) return;

  const pngs = new Map<string, string | null>();
  for (const name of new Set(pictures.map((p) => p.image.path))) {
    const pdf = pdfs.get(name);
    let png: string | null = null;
    if (pdf && rasterize) {
      try {
        const bytes = await rasterize(pdf.bytes);
        png = `${name.replace(/\.pdf$/i, "")}.png`;
        result.attachments.push({ name: png, bytes, mime: "image/png" });
      } catch {
        png = null;
      }
    }
    pngs.set(name, png);
  }

  let textN = Math.max(
    0,
    ...result.doc.pages.flatMap((page) =>
      page.textBoxes.map((box) => Number(/^t(\d+)$/.exec(box.id)?.[1] ?? 0)),
    ),
  );
  const shown = new Set<number>();
  const noted = new Set<number>();
  let shownCount = 0;
  for (const { page, index, image } of pictures) {
    const png = pngs.get(image.path);
    if (png) {
      image.path = png;
      shown.add(index + 1);
      shownCount++;
      continue;
    }
    page.images = page.images.filter((other) => other !== image);
    const note: TextBoxElement = {
      id: `t${++textN}`,
      x: image.x,
      y: image.y,
      w: Math.max(80, image.w),
      h: Math.max(24, image.h),
      text: `A PDF was placed here: ${image.path}, saved next to this notebook.`,
      color: "#444444",
      fontSize: 16,
      fill: "#f2f2f2",
    };
    page.textBoxes.push(note);
    noted.add(index + 1);
  }
  // A PDF now shown as a PNG, and not the paper of any page, need not be saved twice.
  const papers = new Set(
    result.doc.pages.map((page) => (page.backdrop.kind === "pdf" ? page.backdrop.path : "")),
  );
  result.attachments = result.attachments.filter((a) => !(pngs.get(a.name) && !papers.has(a.name)));
  const pagesText = (pages: Set<number>): string =>
    pages.size === 1
      ? `page ${[...pages][0]}`
      : `pages ${[...pages].sort((a, b) => a - b).join(", ")}`;
  if (shown.size > 0) {
    result.warnings.push(
      `${plural(shownCount, "PDF placed as a picture", "PDFs placed as pictures")} came over ` +
        `as an image of its first page (${pagesText(shown)}).`,
    );
  }
  if (noted.size > 0) {
    result.warnings.push(
      `${plural(pictures.length - shownCount, "PDF placed as a picture", "PDFs placed as pictures")} could not ` +
        `be shown; a note on the page says where it was saved (${pagesText(noted)}).`,
    );
  }
}
