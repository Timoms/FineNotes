import { expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { handwritingProvider } from "../../src/plugin-host/handwriting";
import { PluginHost } from "../../src/plugin-host/host";
import { handwritingPlugin } from "../../src/plugins/handwriting";
import type { DocumentService, HandwritingModel } from "../../src/sdk";

vi.stubGlobal("window", globalThis);

it("closes the reading dialog and ignores a model result after document replacement", async () => {
  let finish!: (model: HandwritingModel) => void;
  const pending = new Promise<HandwritingModel>((resolve) => {
    finish = resolve;
  });
  const read = vi.fn(async () => ({ segment: 0, lines: [] }));
  const status = vi.fn();
  const show = vi.fn();
  const dispose = vi.fn();
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [handwritingPlugin()],
    services: {
      commands: commands.provider,
      document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
      handwriting: handwritingProvider({
        background: () => null,
        wordCheck: () => null,
        registerSelectionReader: () => ({ dispose() {} }),
        watchWordChecking: () => ({ dispose() {} }),
        watchWordCorrections: () => ({ dispose() {} }),
        learn: async () => {},
        enabled: () => true,
        revision: () => 1,
        page: () => ({ number: 1, read }),
        model: () => pending,
        readingDialog: () => ({ current: true, status, show, dispose }),
        practice: () => ({ setCount: 1, writtenSets: [] }),
        createPractice: async () => {},
        createSymbolPractice: async () => {},
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "first");
  await host.start();
  commands.execute("handwriting/read-page", "view");
  expect(status).toHaveBeenCalledWith("Loading the model…");
  host.changeViewDocument("view", "second");
  expect(dispose).toHaveBeenCalledOnce();
  finish({ name: "model", layers: 1, hidden: 1, lmContexts: 0, simd: false });
  await pending;
  await Promise.resolve();
  expect(read).not.toHaveBeenCalled();
  expect(show).not.toHaveBeenCalled();
  await host.dispose();
});

it("shows recognition results and reports model errors without stopping the plugin", async () => {
  const model = { name: "model", layers: 1, hidden: 1, lmContexts: 0, simd: false };
  const read = vi.fn(async () => ({ segment: 2, lines: [] }));
  const load = vi.fn(async () => model);
  const status = vi.fn();
  const show = vi.fn();
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  const host = new PluginHost({
    definitions: [handwritingPlugin()],
    services: {
      commands: commands.provider,
      document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
      handwriting: handwritingProvider({
        background: () => null,
        wordCheck: () => null,
        registerSelectionReader: () => ({ dispose() {} }),
        watchWordChecking: () => ({ dispose() {} }),
        watchWordCorrections: () => ({ dispose() {} }),
        learn: async () => {},
        enabled: () => true,
        revision: () => 1,
        page: () => ({ number: 2, read }),
        model: load,
        readingDialog: () => ({ current: true, status, show, dispose() {} }),
        practice: () => ({ setCount: 1, writtenSets: [] }),
        createPractice: async () => {},
        createSymbolPractice: async () => {},
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  await host.start();
  commands.execute("handwriting/read-page", "view");
  await vi.waitFor(() =>
    expect(show).toHaveBeenCalledWith(model, { segment: 2, lines: [] }, expect.any(Number)),
  );
  load.mockRejectedValueOnce(new Error("missing model"));
  commands.execute("handwriting/read-page", "view");
  await vi.waitFor(() =>
    expect(status).toHaveBeenCalledWith("Could not read the page: missing model"),
  );
  expect(host.status("handwriting")?.state).toBe("active");
  await host.dispose();
});
