import { expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { notebookExportProvider } from "../../src/plugin-host/notebook-export";
import { notebookExportPlugin } from "../../src/plugins/notebook-export";
import type { PdfExportHandler, PdfExportJob } from "../../src/sdk";

it("selects the composer for PDF backdrops and refuses work after disable", async () => {
  let current!: () => boolean;
  let handler!: PdfExportHandler;
  const dispose = vi.fn();
  const host = new PluginHost({
    definitions: [notebookExportPlugin()],
    services: {
      notebookExport: notebookExportProvider((_view, active, callback) => {
        current = active;
        handler = callback;
        return { dispose };
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  const job: PdfExportJob = {
    get current() {
      return current();
    },
    hasPdfBackdrop: true,
    stream: vi.fn(async () => {}),
    compose: vi.fn(async () => {}),
  };
  await handler.run(job);
  expect(job.compose).toHaveBeenCalledOnce();
  expect(job.stream).not.toHaveBeenCalled();
  expect(handler.progress(1, 3)).toBe("Rendering page 2 of 3…");
  expect(handler.progress(3, 3)).toBe("Saving…");
  const events: string[] = [];
  handler.open({
    current: true,
    close: () => events.push("close"),
    open: () => events.push("open"),
  });
  expect(events).toEqual(["close", "open"]);
  host.closeView("view");
  expect(handler.progress(1, 3)).toBe("");
  handler.open({
    current: true,
    close: () => events.push("close"),
    open: () => events.push("open"),
  });
  expect(events).toEqual(["close", "open"]);
  expect(handler.pages({ scope: "all", total: 2, current: 0, chosen: [] })).toEqual([]);
  await handler.run(job);
  expect(job.compose).toHaveBeenCalledOnce();
  expect(handler.parse("1-2", 2)).toEqual({ ok: false, error: "Export is unavailable." });
  await host.disable("notebook-export");
  expect(handler.pages({ scope: "all", total: 2, current: 0, chosen: [] })).toEqual([]);
  await handler.run(job);
  expect(job.compose).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  await host.dispose();
});

it("preserves page order, deselection and shift selection", async () => {
  const { pdfExportHandler } = await import("../../src/plugins/notebook-export");
  const selection = { scope: "all" as const, total: 4, current: 1, chosen: [] };
  expect(pdfExportHandler.pages(selection)).toEqual([0, 1, 2, 3]);
  expect(pdfExportHandler.toggle(selection, 1, null, false)).toEqual([0, 2, 3]);
  const custom = { ...selection, scope: "custom" as const, chosen: [3] };
  expect(pdfExportHandler.pages(custom)).toEqual([3]);
  expect(pdfExportHandler.parse("4, 2-1", 4)).toEqual({ ok: true, pages: [3, 1, 0] });
  expect(pdfExportHandler.parse("5", 4).ok).toBe(false);
  expect(pdfExportHandler.toggle(custom, 0, 2, true)).toEqual([3, 2, 1, 0]);
});

it("reports a failed dialog export and suppresses completion after cancellation", async () => {
  const { exportDialog } = await import("../../src/plugins/notebook-export");
  let active = true;
  let finish!: () => void;
  const rendering = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const success = vi.fn();
  const failure = vi.fn();
  const job = {
    get current() {
      return active;
    },
    begin: () => true,
    render: () => rendering,
    success,
    failure,
  };
  const pending = exportDialog(job);
  active = false;
  finish();
  await pending;
  expect(success).not.toHaveBeenCalled();
  expect(failure).not.toHaveBeenCalled();

  active = true;
  const error = new Error("disk full");
  await exportDialog({
    ...job,
    current: true,
    render: async () => {
      throw error;
    },
  });
  expect(failure).toHaveBeenCalledWith(error);
});

it("starts sharing synchronously only for a current view", async () => {
  const { pdfExportHandler } = await import("../../src/plugins/notebook-export");
  const share = vi.fn();
  pdfExportHandler.share({ current: true, share });
  expect(share).toHaveBeenCalledOnce();
  pdfExportHandler.share({ current: false, share });
  expect(share).toHaveBeenCalledOnce();
});
