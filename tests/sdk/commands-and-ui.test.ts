import { describe, expect, it } from "vitest";
import { CommandRegistry, type CommandPort } from "../../src/plugin-host/commands";
import { PluginHost, type PluginProblem } from "../../src/plugin-host/host";
import { ToolbarRegistry, uiProvider, type DialogPort } from "../../src/plugin-host/ui";
import { CHANGELOG_TITLE, changelogPlugin } from "../../src/plugins/changelog";
import {
  isPluginHostError,
  type Control,
  type FineNotesPlugin,
  type PluginContext,
  type PluginDefinition,
  type ViewContext,
} from "../../src/sdk";

interface PaletteCommand {
  id: string;
  name: string;
  checkCallback: (checking: boolean) => boolean;
}

interface OpenDialog {
  title: string;
  controls: readonly Control[];
  width?: "normal" | "wide";
  closed: () => void;
  disposed: boolean;
}

/** Fake Obsidian palette, dialogs and notices around the real registries. */
function harness(definitions: PluginDefinition[], closeDialogImmediately = false) {
  const palette = new Map<string, PaletteCommand>();
  const port: CommandPort = {
    add: (command) => {
      if (palette.has(command.id)) throw new Error(`palette already has ${command.id}`);
      palette.set(command.id, command);
    },
    remove: (id) => palette.delete(id),
  };
  let activeView: string | null = null;
  const commands = new CommandRegistry(port, () => activeView);
  const toolbar = new ToolbarRegistry();
  const dialogs: OpenDialog[] = [];
  const dialogPort: DialogPort = {
    open: ({ title, controls, width, closed }) => {
      const dialog: OpenDialog = { title, controls, width, closed, disposed: false };
      dialogs.push(dialog);
      if (closeDialogImmediately) closed();
      return { dispose: () => void (dialog.disposed = true) };
    },
  };
  const notices: string[] = [];
  const problems: PluginProblem[] = [];
  const host = new PluginHost({
    definitions,
    services: {
      commands: commands.provider,
      ui: uiProvider({ toolbar, commands, dialogs: dialogPort, notice: (m) => notices.push(m) }),
    },
    report: (problem) => problems.push(problem),
  });
  return {
    host,
    palette,
    commands,
    toolbar,
    dialogs,
    notices,
    problems,
    setActiveView: (view: string | null) => (activeView = view),
  };
}

function plugin(
  id: string,
  activate: (context: PluginContext) => void | Promise<void>,
): PluginDefinition {
  return {
    manifest: { id, name: id, version: "1.0.0", api: "^0.2.0", capabilities: ["commands", "ui"] },
    create: (): FineNotesPlugin => ({ activate }),
  };
}

const errorCode = (problem: PluginProblem | undefined) =>
  isPluginHostError(problem?.error) ? problem.error.code : undefined;

describe("commands", () => {
  it("installs a plugin command in the palette under its namespaced id", async () => {
    const runs: (string | null)[] = [];
    const h = harness([
      plugin("demo", (context) => {
        context.service("commands").register({
          id: "demo/go",
          label: "Go",
          run: (view) => void runs.push(view?.id ?? null),
        });
      }),
    ]);
    await h.host.start();
    const command = h.palette.get("demo/go");
    expect(command?.name).toBe("Go");
    expect(command?.checkCallback(true)).toBe(true);
    expect(runs).toEqual([]);
    command?.checkCallback(false);
    expect(runs).toEqual([null]);
  });

  it("passes the active view's context to available and run", async () => {
    const seen: (string | null)[] = [];
    const h = harness([
      plugin("demo", (context) => {
        context.service("commands").register({
          id: "demo/go",
          label: "Go",
          available: (view) => view !== null,
          run: (view) => void seen.push(view?.document ?? null),
        });
      }),
    ]);
    h.host.openView("v1", "doc-1");
    await h.host.start();
    const command = h.palette.get("demo/go")!;
    expect(command.checkCallback(true)).toBe(false);
    h.setActiveView("v1");
    expect(command.checkCallback(true)).toBe(true);
    command.checkCallback(false);
    expect(seen).toEqual(["doc-1"]);
  });

  it("keeps a reserved legacy id only for its own contribution", async () => {
    const h = harness([
      plugin("thief", (context) => {
        context.service("commands").register({
          id: "thief/show",
          label: "Steal",
          legacyObsidianId: "view-changelog",
          run: () => undefined,
        });
      }),
      changelogPlugin(() => "notes"),
    ]);
    await h.host.start();
    expect(h.host.status("thief")?.state).toBe("failed");
    expect(errorCode(h.problems.find((p) => p.pluginId === "thief"))).toBe("PermissionDenied");
    expect(h.palette.get("view-changelog")?.name).toBe("Show the changelog");
    expect(h.palette.has("thief/show")).toBe(false);
  });

  it("rejects an empty label and another plugin's namespace", async () => {
    const h = harness([
      plugin("blank", (context) => {
        context.service("commands").register({ id: "blank/x", label: " ", run: () => undefined });
      }),
      plugin("squatter", (context) => {
        context.service("commands").register({ id: "other/x", label: "X", run: () => undefined });
      }),
    ]);
    await h.host.start();
    expect(h.host.status("blank")?.state).toBe("failed");
    expect(h.host.status("squatter")?.state).toBe("failed");
    expect(h.palette.size).toBe(0);
  });

  it("isolates a throwing callback and reports it", async () => {
    const h = harness([
      plugin("broken", (context) => {
        context.service("commands").register({
          id: "broken/go",
          label: "Go",
          available: () => {
            throw new Error("no");
          },
          run: () => undefined,
        });
      }),
    ]);
    await h.host.start();
    expect(h.palette.get("broken/go")?.checkCallback(true)).toBe(false);
    expect(h.problems.some((p) => p.pluginId === "broken")).toBe(true);
  });

  it("removes the palette entry when the plugin is disabled, and restores it on enable", async () => {
    const h = harness([changelogPlugin(() => "notes")]);
    await h.host.start();
    expect(h.palette.has("view-changelog")).toBe(true);
    await h.host.disable("changelog");
    expect(h.palette.has("view-changelog")).toBe(false);
    expect(h.commands.isAvailable("changelog/show", null)).toBe(false);
    await h.host.enable("changelog");
    expect(h.palette.has("view-changelog")).toBe(true);
  });

  it("installs nothing when activation fails after registering", async () => {
    const h = harness([
      plugin("half", (context) => {
        context.service("commands").register({ id: "half/a", label: "A", run: () => undefined });
        throw new Error("later failure");
      }),
    ]);
    await h.host.start();
    expect(h.palette.size).toBe(0);
    expect(h.host.liveResourceCount()).toBe(0);
  });
});

describe("toolbar items", () => {
  it("lists an item while its plugin runs and runs the plugin's command in the tapped view", async () => {
    const runs: (string | null)[] = [];
    const h = harness([
      plugin("demo", (context) => {
        context.service("commands").register({
          id: "demo/go",
          label: "Go",
          run: (view) => void runs.push(view?.id ?? null),
        });
        context.service("ui").toolbar({
          id: "demo/button",
          label: "Go",
          icon: "star",
          action: { command: "demo/go" },
        });
      }),
    ]);
    let changes = 0;
    h.toolbar.subscribe(() => changes++);
    h.host.openView("v1", "doc");
    await h.host.start();
    expect(h.toolbar.items().map((item) => [item.id, item.label, item.icon])).toEqual([
      ["demo/button", "Go", "star"],
    ]);
    h.toolbar.get("demo/button")?.run("v1");
    expect(runs).toEqual(["v1"]);
    await h.host.disable("demo");
    expect(h.toolbar.items()).toEqual([]);
    expect(changes).toBe(2);
  });

  it("refuses an item that runs another plugin's command", async () => {
    const h = harness([
      changelogPlugin(() => "notes"),
      plugin("hijack", (context) => {
        context.service("ui").toolbar({
          id: "hijack/button",
          label: "Hijack",
          icon: "star",
          action: { command: "changelog/show" },
        });
      }),
    ]);
    await h.host.start();
    expect(h.host.status("hijack")?.state).toBe("failed");
    expect(h.toolbar.has("hijack/button")).toBe(false);
    expect(h.toolbar.has("changelog/button")).toBe(true);
  });
});

describe("dialogs", () => {
  async function withDialogPlugin(closeDialogImmediately = false) {
    let context!: PluginContext;
    let view!: ViewContext;
    const h = harness(
      [
        plugin("demo", (c) => {
          context = c;
          c.onView((v) => void (view = v));
        }),
      ],
      closeDialogImmediately,
    );
    h.host.openView("v1", "doc-1");
    await h.host.start();
    return { h, ui: () => context.service("ui"), view: () => view };
  }

  it("closes a view's dialog when that view switches notebook", async () => {
    const { h, ui, view } = await withDialogPlugin();
    ui().openDialog(view(), "Title", [{ kind: "markdown", id: "m", markdown: "x" }]);
    expect(h.dialogs).toHaveLength(1);
    h.host.changeViewDocument("v1", "doc-2");
    expect(h.dialogs[0]!.disposed).toBe(true);
  });

  it("closes a plugin-wide dialog when the plugin is disabled", async () => {
    const { h, ui } = await withDialogPlugin();
    ui().openDialog(null, "Title", []);
    await h.host.disable("demo");
    expect(h.dialogs[0]!.disposed).toBe(true);
    expect(h.host.liveResourceCount()).toBe(0);
  });

  it("stops owning a dialog the user closed", async () => {
    const { h, ui } = await withDialogPlugin();
    const before = h.host.liveResourceCount();
    ui().openDialog(null, "Title", []);
    expect(h.host.liveResourceCount()).toBe(before + 1);
    h.dialogs[0]!.closed();
    expect(h.host.liveResourceCount()).toBe(before);
  });

  it("does not retain a dialog closed while opening", async () => {
    const { h, ui } = await withDialogPlugin(true);
    const before = h.host.liveResourceCount();
    const handle = ui().openDialog(null, "Title", []);
    expect(h.dialogs[0]!.disposed).toBe(true);
    expect(h.host.liveResourceCount()).toBe(before);
    handle.dispose();
    expect(h.host.liveResourceCount()).toBe(before);
  });

  it("refuses a stale view and a number control it cannot draw", async () => {
    const { h, ui, view } = await withDialogPlugin();
    const old = view();
    h.host.changeViewDocument("v1", "doc-2");
    expect(() => ui().openDialog(old, "Title", [])).toThrow(
      expect.objectContaining({ code: "StaleContext" }),
    );
    const badNumber: Control = {
      kind: "number",
      id: "n",
      label: "N",
      min: 5,
      max: 1,
      step: 1,
      read: () => 2,
      change: () => undefined,
    };
    expect(() =>
      ui().openDialog(null, "Title", [
        { kind: "group", id: "g", label: "G", children: [badNumber] },
      ]),
    ).toThrow(expect.objectContaining({ code: "InvalidInput" }));
    expect(h.dialogs).toHaveLength(0);
  });

  it("opens a wide dialog on request and refuses an unknown width", async () => {
    const { h, ui } = await withDialogPlugin();
    ui().openDialog(null, "Title", []);
    ui().openDialog(null, "Wide", [], { width: "wide" });
    expect(h.dialogs.map((dialog) => dialog.width)).toEqual(["normal", "wide"]);
    expect(() => ui().openDialog(null, "Huge", [], { width: "huge" as never })).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    expect(h.dialogs).toHaveLength(2);
  });

  it("forwards notices", async () => {
    const { h, ui } = await withDialogPlugin();
    ui().notice("Saved");
    expect(h.notices).toEqual(["Saved"]);
  });
});

describe("changelog plugin", () => {
  it("shows the release notes in a host dialog under the old command id", async () => {
    let notes = "## 1.0\nFirst.";
    const h = harness([changelogPlugin(() => notes)]);
    await h.host.start();
    notes = "## 2.0\nSecond.";
    h.palette.get("view-changelog")?.checkCallback(false);
    await Promise.resolve();
    expect(h.dialogs).toHaveLength(1);
    expect(h.dialogs[0]!.title).toBe(CHANGELOG_TITLE);
    expect(h.dialogs[0]!.controls).toEqual([
      { kind: "markdown", id: "notes", markdown: "## 2.0\nSecond." },
    ]);
  });

  it("offers a toolbar action that opens the same dialog", async () => {
    const h = harness([changelogPlugin(() => "notes")]);
    await h.host.start();
    h.toolbar.get("changelog/button")?.run(null);
    await Promise.resolve();
    expect(h.dialogs.map((d) => d.title)).toEqual([CHANGELOG_TITLE]);
  });
});
