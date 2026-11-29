import { describe, expect, it, vi } from "vitest";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { EditingActionsRegistry } from "../../src/plugin-host/editing-actions";
import { PluginHost } from "../../src/plugin-host/host";
import { nativeToolProvider } from "../../src/plugin-host/native-tools";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import { laserPlugin } from "../../src/plugins/laser";
import { selectionPlugin } from "../../src/plugins/selection";
import { selectionProvider } from "../../src/plugin-host/selection";
import type { Control, NativeTool, NativeToolService, ViewContext } from "../../src/sdk";

describe("production laser plugin", () => {
  it("uses the host trail, shows its existing note and releases the active tool", async () => {
    let active: NativeTool | "pen" = "pen";
    let controls: readonly Control[] = [];
    let disposed = false;
    const toolbar = new ToolbarRegistry();
    const commands = new CommandRegistry({ add: () => {}, remove: () => {} }, () => "v");
    const release = vi.fn(() => (active = "pen"));
    const host = new PluginHost({
      definitions: [laserPlugin()],
      services: {
        nativeTools: nativeToolProvider({
          active: (_view, tool) => active === tool,
          select: (_view, tool) => (active = tool),
          release,
        }),
        ui: uiProvider({
          toolbar,
          commands,
          dialogs: { open: () => ({ dispose: () => {} }) },
          notice: () => {},
          openOptions: (options) => {
            controls = options.controls;
            return { dispose: () => (disposed = true) };
          },
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    host.openView("v", "first");
    const button = toolbar.get("laser/button")!;
    expect(button.legacyToolbarId).toBe("laser");
    expect(button.showCaret).toBe(false);
    button.run("v");
    expect(active).toBe("laser");
    expect(controls).toHaveLength(0);
    button.run("v");
    expect(controls).toEqual([
      {
        kind: "note",
        id: "description",
        text: "Laser pointer (L): its trail fades and is never saved",
        icon: "pointer",
        tone: "danger",
      },
    ]);
    host.changeViewDocument("v", "second");
    expect(active).toBe("laser");
    expect(disposed).toBe(true);
    await host.disable("laser");
    expect(release).toHaveBeenCalledWith("v", "laser");
    expect(active).toBe("pen");
    await host.dispose();
  });

  it("does not disturb a different selected tool when a plugin is disabled", async () => {
    let active: NativeTool | "pen" = "select";
    const toolbar = new ToolbarRegistry();
    const commands = new CommandRegistry({ add: () => {}, remove: () => {} }, () => "v");
    const release = vi.fn(() => (active = "pen"));
    const host = new PluginHost({
      definitions: [laserPlugin(), selectionPlugin()],
      services: {
        nativeTools: nativeToolProvider({
          active: (_view, tool) => active === tool,
          select: (_view, tool) => (active = tool),
          release,
        }),
        selection: selectionProvider({
          registerGesture: () => ({ dispose() {} }),
          read: () => "freehand",
          setMode: () => {},
        }),
        ui: uiProvider({
          toolbar,
          commands,
          editingActions: new EditingActionsRegistry(),
          dialogs: { open: () => ({ dispose: () => {} }) },
          notice: () => {},
          openOptions: () => ({ dispose: () => {} }),
        }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "document");
    await host.disable("laser");
    expect(active).toBe("select");
    expect(release).not.toHaveBeenCalled();
    await host.disable("selection");
    expect(release).toHaveBeenCalledWith("v", "select");
    await host.dispose();
  });

  it("rejects unknown tools and stale view contexts", async () => {
    let service!: NativeToolService;
    let view!: ViewContext;
    const select = vi.fn();
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "demo",
            name: "Demo",
            version: "1.0.0",
            api: "^0.2.0",
            capabilities: ["nativeTools"],
          },
          create: () => ({
            activate: (context) => {
              service = context.service("nativeTools");
              context.onView((next) => {
                view = next;
              });
            },
          }),
        },
      ],
      services: {
        nativeTools: nativeToolProvider({ active: () => false, select, release: () => {} }),
      },
      report: () => {},
    });
    await host.start();
    host.openView("v", "first");
    // @ts-expect-error Validate untyped runtime callers too.
    expect(() => service.select(view, "invalid")).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    const old = view;
    host.changeViewDocument("v", "second");
    expect(() => service.select(old, "laser")).toThrow(
      expect.objectContaining({ code: "StaleContext" }),
    );
    expect(select).not.toHaveBeenCalled();
    await host.dispose();
  });
});
