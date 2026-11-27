import { expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { notebookImportProvider } from "../../src/plugin-host/notebook-import";
import { notebookImportPlugin } from "../../src/plugins/notebook-import";
import type { NotebookImportJob } from "../../src/sdk";

it("stops a batch after the current file when the plugin is disabled", async () => {
  let current!: () => boolean;
  let run!: (job: NotebookImportJob) => Promise<void>;
  let resume!: () => void;
  const pendingFile = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const process = vi.fn(async () => pendingFile);
  const dispose = vi.fn();
  const host = new PluginHost({
    definitions: [notebookImportPlugin()],
    services: {
      notebookImport: notebookImportProvider((active, callback) => {
        current = active;
        run = callback;
        return { dispose };
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  await host.start();
  const job: NotebookImportJob = {
    get current() {
      return current();
    },
    count: 2,
    process,
  };
  const batch = run(job);
  expect(process).toHaveBeenCalledOnce();
  await host.disable("notebook-import");
  resume();
  await batch;
  expect(process).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  await run(job);
  expect(process).toHaveBeenCalledOnce();
  await host.dispose();
});
