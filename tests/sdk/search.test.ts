import { describe, expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { searchProvider } from "../../src/plugin-host/search";
import { searchPlugin } from "../../src/plugins/search";
import type { SearchDialog } from "../../src/sdk";

describe("notebook search plugin", () => {
  it("searches and navigates through the SDK, and revokes a stale or disabled dialog", async () => {
    let revision = 1;
    let dialog: SearchDialog | undefined;
    const close = vi.fn();
    const show = vi.fn(
      async (_view: string, _page: number, _query: string, _current: () => boolean) => {},
    );
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [searchPlugin()],
      services: {
        commands: commands.provider,
        search: searchProvider({
          revision: () => revision,
          index: async () => [{ pageIndex: 0, sources: [{ kind: "text", text: "Café notes" }] }],
          show,
          dialog: (_view, options) => {
            dialog = options;
            return { dispose: close };
          },
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    commands.execute("search/open", "view");
    await vi.waitFor(() => expect(dialog).toBeDefined());
    expect(dialog!.find("cafe").hits[0]?.pageIndex).toBe(0);
    dialog!.choose(0, "cafe");
    expect(show).toHaveBeenCalledOnce();
    const current = show.mock.calls[0]![3];
    expect(current()).toBe(true);
    revision++;
    expect(current()).toBe(false);
    expect(dialog!.find("cafe").hits).toEqual([]);
    dialog!.choose(0, "cafe");
    expect(show).toHaveBeenCalledOnce();
    host.changeViewDocument("view", "other");
    expect(close).toHaveBeenCalledOnce();
    dialog = undefined;
    commands.execute("search/open", "view");
    await vi.waitFor(() => expect(dialog).toBeDefined());
    expect(dialog!.initial).toBe("cafe");
    await host.disable("search");
    expect(close).toHaveBeenCalledTimes(2);
    expect(commands.isAvailable("search/open", "view")).toBe(false);
    await host.dispose();
  });

  it("does not open a pending index after document replacement", async () => {
    let finish!: (pages: never[]) => void;
    const pending = new Promise<never[]>((resolve) => {
      finish = resolve;
    });
    const open = vi.fn(() => ({ dispose() {} }));
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [searchPlugin()],
      services: {
        commands: commands.provider,
        search: searchProvider({
          revision: () => 1,
          index: () => pending,
          show: async () => {},
          dialog: open,
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    host.openView("view", "doc");
    await host.start();
    commands.execute("search/open", "view");
    host.changeViewDocument("view", "other");
    finish([]);
    await pending;
    await Promise.resolve();
    expect(open).not.toHaveBeenCalled();
    await host.dispose();
  });

  it("reports an index failure and withdraws the command", async () => {
    const failure = new Error("index unavailable");
    const report = vi.fn();
    const open = vi.fn(() => ({ dispose() {} }));
    const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
    const host = new PluginHost({
      definitions: [searchPlugin()],
      services: {
        commands: commands.provider,
        search: searchProvider({
          revision: () => 1,
          index: async () => {
            throw failure;
          },
          show: async () => {},
          dialog: open,
        }),
      },
      report,
    });
    host.openView("view", "doc");
    await host.start();
    commands.execute("search/open", "view");
    await vi.waitFor(() =>
      expect(report).toHaveBeenCalledWith(expect.objectContaining({ error: failure })),
    );
    await vi.waitFor(() => expect(commands.isAvailable("search/open", "view")).toBe(false));
    expect(open).not.toHaveBeenCalled();
    await host.dispose();
  });
});
