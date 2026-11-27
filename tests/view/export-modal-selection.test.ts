import { expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { ExportPdfHost } from "../../src/view/export-modal";
import type { PdfExportOpenJob } from "../../src/sdk";
import type { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));
vi.mock("../../src/view/dialog-keyboard", () => ({
  DialogKeyboard: class {
    end(): void {}
  },
}));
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

it("opens only the saved PDF and expires the action after the click", () => {
  vi.stubGlobal("navigator", {});
  try {
    let retained!: PdfExportOpenJob;
    const open = vi.fn();
    const host = {
      pageCount: 1,
      currentPage: 0,
      current: () => true,
      openResult: (job: PdfExportOpenJob) => {
        retained = job;
        job.open();
        job.close();
        job.open();
        job.open();
      },
      open,
    } as unknown as ExportPdfHost;
    const modal = new ExportPdfModal({} as App, host);
    Object.assign(modal, { isOpen: true });
    const subject = modal as unknown as {
      renderDone(saved: { path: string; name: string; bytes: ArrayBuffer }): void;
    };
    subject.renderDone({ path: "Exports/test.pdf", name: "test.pdf", bytes: new ArrayBuffer(0) });
    const content = modal.contentEl as unknown as FakeEl;
    const button = content
      .find("finenotes-x-ask-actions")
      ?.children.find((child) => child.text === "Open");
    expect(button).toBeDefined();
    button!.dispatch("click");
    retained.open();
    expect(open).toHaveBeenCalledExactlyOnceWith("Exports/test.pdf");
  } finally {
    vi.unstubAllGlobals();
  }
});
