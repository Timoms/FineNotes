import { expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ExportPdfHost } from "../../src/view/export-modal";

vi.mock("obsidian", () => import("../fakes/obsidian"));
const { ExportPdfModal } = await import("../../src/view/export-modal");
const { pdfExportHandler } = await import("../../src/plugins/notebook-export");

it("resolves selected pages when Obsidian's modal has a selection property", () => {
  const host = {
    pageCount: 3,
    currentPage: 0,
    pages: pdfExportHandler.pages,
  } as ExportPdfHost;
  const modal = new ExportPdfModal({} as App, host);
  Object.assign(modal, { selection: null });
  const subject = modal as unknown as { pages(): number[] };
  expect(subject.pages()).toEqual([0, 1, 2]);
});
