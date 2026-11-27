import { expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { notebookExportProvider } from "../../src/plugin-host/notebook-export";
import { notebookExportPlugin } from "../../src/plugins/notebook-export";
import type { PdfExportJob } from "../../src/sdk";

it("selects the composer for PDF backdrops and refuses work after disable", async () => {
  let current!: () => boolean;
  let run!: (job: PdfExportJob) => Promise<void>;
  const dispose = vi.fn();
  const host = new PluginHost({
    definitions: [notebookExportPlugin()],
    services: {
      notebookExport: notebookExportProvider((_view, active, callback) => {
        current = active;
        run = callback;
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
  await run(job);
  expect(job.compose).toHaveBeenCalledOnce();
  expect(job.stream).not.toHaveBeenCalled();
  await host.disable("notebook-export");
  await run(job);
  expect(job.compose).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  await host.dispose();
});
