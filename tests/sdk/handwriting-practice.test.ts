import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { PluginHost } from "../../src/plugin-host/host";
import { handwritingProvider } from "../../src/plugin-host/handwriting";
import { handwritingPlugin } from "../../src/plugins/handwriting";
import type { DocumentService, HandwritingService, PluginDefinition } from "../../src/sdk";

const readingPorts = {
  background: () => null,
  wordCheck: () => null,
  registerSelectionReader: () => ({ dispose() {} }),
  watchWordChecking: () => ({ dispose() {} }),
  watchWordCorrections: () => ({ dispose() {} }),
  learn: async (_signal: AbortSignal) => {},
  enabled: () => true,
  revision: () => 1,
  page: () => null,
  model: async () => ({ name: "test", layers: 1, hidden: 1, lmContexts: 0, simd: false }),
  readingDialog: () => ({ current: true, status() {}, show() {}, dispose() {} }),
};

describe("handwriting practice plugin", () => {
  it("chooses the least used set and withdraws both commands on disable", async () => {
    const create = vi.fn(async (_set: number) => {});
    const symbols = vi.fn(async () => {});
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => null);
    const host = new PluginHost({
      definitions: [handwritingPlugin()],
      services: {
        commands: commands.provider,
        document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
        handwriting: handwritingProvider({
          ...readingPorts,
          practice: () => ({ setCount: 3, writtenSets: [1, 1, 2, null] }),
          createPractice: create,
          createSymbolPractice: symbols,
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    commands.execute("handwriting/practice", null);
    commands.execute("handwriting/symbol-practice", null);
    expect(create).toHaveBeenCalledWith(3);
    expect(symbols).toHaveBeenCalledOnce();
    await host.disable("handwriting");
    expect(commands.isAvailable("handwriting/practice", null)).toBe(false);
    expect(commands.isAvailable("handwriting/symbol-practice", null)).toBe(false);
    await host.dispose();
  });

  it("rejects invalid sets and revokes a retained service after disable", async () => {
    let service!: HandwritingService;
    const create = vi.fn(async (_set: number) => {});
    const definition: PluginDefinition = {
      manifest: {
        id: "demo",
        name: "Demo",
        version: "1.0.0",
        api: "^0.2.0",
        capabilities: ["handwriting"],
      },
      create: () => ({
        activate: (context) => {
          service = context.service("handwriting");
        },
      }),
    };
    const host = new PluginHost({
      definitions: [definition],
      services: {
        handwriting: handwritingProvider({
          ...readingPorts,
          practice: () => ({ setCount: 2, writtenSets: [1] }),
          createPractice: create,
          createSymbolPractice: async () => {},
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    await expect(service.createPractice(3)).rejects.toMatchObject({ code: "InvalidInput" });
    expect(create).not.toHaveBeenCalled();
    await host.disable("demo");
    expect(() => service.practice()).toThrowError(
      expect.objectContaining({ code: "StaleContext" }),
    );
    await host.dispose();
  });

  it("cancels the plugin-owned learning job on disable", async () => {
    let signal: AbortSignal | undefined;
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => null);
    const host = new PluginHost({
      definitions: [handwritingPlugin()],
      services: {
        commands: commands.provider,
        document: () => ({ subscribe: () => ({ dispose() {} }) }) as unknown as DocumentService,
        handwriting: handwritingProvider({
          ...readingPorts,
          learn: async (lifetime) => {
            signal = lifetime;
          },
          practice: () => ({ setCount: 1, writtenSets: [] }),
          createPractice: async () => {},
          createSymbolPractice: async () => {},
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    commands.execute("handwriting/learn", null);
    expect(signal?.aborted).toBe(false);
    await host.disable("handwriting");
    expect(signal?.aborted).toBe(true);
    await host.dispose();
  });
});
