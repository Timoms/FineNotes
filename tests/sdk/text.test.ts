import { describe, expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { nativeToolProvider } from "../../src/plugin-host/native-tools";
import { textProvider } from "../../src/plugin-host/text";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import { textPlugin } from "../../src/plugins/text";
import type { Control, TextService, ViewContext } from "../../src/sdk";

vi.mock("obsidian", () => import("../view/fake-obsidian"));
const { Toolbar } = await import("../../src/view/toolbar");

function adapter() {
  const callbacks = {
    onTextStyle: vi.fn(),
    onTextToolChange: vi.fn(),
    onTextList: vi.fn(),
    onTextDelete: vi.fn(),
    onRecentColors: vi.fn(),
    onPickFromPage: vi.fn(),
    notebookColors: () => ["#123456"],
  };
  const state = { tool: "pen", textStyle: { color: "#1a1a1a", fontSize: 22 } };
  const toolbar = Object.assign(Object.create(Toolbar.prototype), {
    state,
    callbacks,
    palette: ["#000000"],
    textTarget: null,
  }) as InstanceType<typeof Toolbar>;
  return { toolbar, callbacks, state };
}

function find(controls: readonly Control[], id: string): Control {
  const flatten = (items: readonly Control[]): Control[] =>
    items.flatMap((control) =>
      control.kind === "group" || control.kind === "submenu"
        ? [control, ...flatten(control.children)]
        : [control],
    );
  const found = flatten(controls).find((control) => control.id === id);
  if (!found) throw new Error(`Missing control ${id}`);
  return found;
}

describe("production text plugin", () => {
  it("preserves every preset and formatting control, persistence and host editing operation", async () => {
    const { toolbar: adapterToolbar, callbacks, state } = adapter();
    const registry = new ToolbarRegistry();
    const preview = vi.fn();
    let active = false;
    let controls: readonly Control[] = [];
    let pagePick: ((color: string | null) => void) | undefined;
    const host = new PluginHost({
      definitions: [textPlugin()],
      services: {
        nativeTools: nativeToolProvider({
          active: () => active,
          select: () => {
            active = true;
          },
          release: () => {
            active = false;
          },
        }),
        text: textProvider({
          read: () => adapterToolbar.readPluginText(),
          change: (_view, change) => adapterToolbar.changePluginText(change),
          previewSize: preview,
          pickColor: (_view, done) => {
            pagePick = done;
          },
        }),
        ui: uiProvider({
          toolbar: registry,
          commands: new CommandRegistry({ add: () => {}, remove: () => {} }, () => "v"),
          dialogs: { open: () => ({ dispose: () => {} }) },
          notice: vi.fn(),
          openOptions: (options) => {
            controls = options.controls;
            return { dispose: options.closed };
          },
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    host.openView("v", "document");
    const button = registry.get("text/button")!;
    expect(button.legacyToolbarId).toBe("text");
    expect(button.hideInPractice).toBe(true);
    button.run("v");
    expect(active).toBe(true);
    expect(controls).toEqual([]);
    button.run("v");

    const choices = (id: string) => {
      const control = find(controls, id);
      if (control.kind !== "option-choices") throw new Error(`Not choices: ${id}`);
      return control;
    };
    expect(choices("presets").choices.map((choice) => choice.id)).toEqual([
      "title",
      "heading",
      "subheading",
      "body",
      "caption",
      "label",
    ]);
    expect(choices("fonts").choices.map((choice) => choice.id)).toEqual([
      "sans",
      "serif",
      "times",
      "mono",
      "verdana",
      "trebuchet",
    ]);
    expect(choices("sizes").choices.map((choice) => Number(choice.id))).toEqual([
      12, 14, 16, 18, 20, 22, 24, 28, 32, 36, 48, 64, 72, 96,
    ]);
    expect(choices("format").choices.map((choice) => choice.id)).toEqual([
      "bold",
      "italic",
      "underline",
      "strike",
      "caps",
    ]);
    expect(choices("alignment").choices).toHaveLength(4);
    expect(choices("spacing").choices).toHaveLength(5);
    expect(choices("lists").choices).toHaveLength(3);
    expect(choices("border-widths").choices).toHaveLength(6);
    expect(choices("corners").choices).toHaveLength(4);
    expect(choices("padding").choices).toHaveLength(4);

    choices("presets").change("title");
    choices("fonts").change("trebuchet");
    choices("sizes").change("28");
    for (const flag of choices("format").choices) choices("format").change(flag.id);
    choices("alignment").change("justify");
    choices("spacing").change("2");
    choices("border-widths").change("16");
    choices("corners").change("24");
    choices("padding").change("18");
    expect(state.textStyle).toMatchObject({
      font: "trebuchet",
      fontSize: 28,
      italic: true,
      underline: true,
      strike: true,
      caps: true,
      align: "justify",
      lineHeight: 2,
      border: { width: 16, color: "#1a1a1a" },
      radius: 24,
      padding: 18,
    });
    expect(state.textStyle).not.toHaveProperty("bold");
    const color = find(controls, "color");
    const fill = find(controls, "fill");
    const border = find(controls, "borderColor");
    if (
      color.kind !== "color-picker" ||
      fill.kind !== "color-picker" ||
      border.kind !== "color-picker"
    )
      throw new Error("Missing text color pickers");
    color.change("#123456", true);
    fill.change("#fff3b0", false);
    expect(fill.read().allowNone).toBe(true);
    fill.change(null, false);
    border.change("#ffffff", false);
    expect(border.closeOnChange).toBe(false);
    border.pickFromPage?.();
    pagePick?.("#abcdef");
    expect(state.textStyle).toMatchObject({ color: "#123456", border: { color: "#abcdef" } });
    expect(state.textStyle).not.toHaveProperty("fill");
    expect(callbacks.onRecentColors).toHaveBeenLastCalledWith(["#abcdef", "#123456"]);

    const pin = find(controls, "pinned");
    const remove = find(controls, "delete");
    const size = find(controls, "size-preview");
    const listMenu = find(controls, "list-menu");
    if (
      pin.kind !== "toggle" ||
      remove.kind !== "action" ||
      size.kind !== "preview-size" ||
      listMenu.kind !== "submenu"
    )
      throw new Error("Missing editing controls");
    expect(listMenu.textGraphic?.()).toEqual({ kind: "list", disabled: true });
    expect(remove.disabled?.()).toBe(true);
    Object.assign(adapterToolbar, { textTarget: { color: "#123456", fontSize: 28 } });
    expect(remove.disabled?.()).toBe(false);
    choices("lists").change("task");
    expect(callbacks.onTextList).toHaveBeenCalledWith("task");
    pin.change(true);
    expect(callbacks.onTextToolChange).toHaveBeenLastCalledWith(state.textStyle, true, false);
    remove.run();
    expect(callbacks.onTextDelete).toHaveBeenCalledOnce();
    size.preview(48);
    expect(preview).toHaveBeenLastCalledWith("v", 48);
    await host.disable("text");
    expect(preview).toHaveBeenLastCalledWith("v", null);
    expect(active).toBe(false);
    expect(registry.get("text/button")).toBeUndefined();
    await host.dispose();
  });

  it("copies snapshots, rejects invalid edits and cancels previews on a document change", async () => {
    const { toolbar, callbacks } = adapter();
    let service!: TextService;
    let view!: ViewContext;
    let pagePick: ((color: string | null) => void) | undefined;
    const preview = vi.fn();
    const host = new PluginHost({
      definitions: [
        {
          manifest: {
            id: "client",
            name: "Client",
            version: "1.0.0",
            api: "^0.1.0",
            capabilities: ["text"],
          },
          create: () => ({
            activate: (context) => {
              service = context.service("text");
              context.onView((current) => {
                view = current;
              });
            },
          }),
        },
      ],
      services: {
        text: textProvider({
          read: () => toolbar.readPluginText(),
          change: (_view, change) => toolbar.changePluginText(change),
          previewSize: preview,
          pickColor: (_view, done) => {
            pagePick = done;
          },
        }),
      },
      report: (problem) => {
        throw problem.error;
      },
    });
    await host.start();
    host.openView("v", "document");
    const state = service.read(view);
    state.style.fontSize = 100;
    state.presets[0]!.patch.fontSize = 100;
    expect(service.read(view).style.fontSize).toBe(22);
    expect(service.read(view).presets[0]!.patch.fontSize).toBe(44);
    for (const patch of [{ fontSize: 0 }, { color: "red" }, { borderWidth: -1 }, { lineHeight: 4 }])
      expect(() => service.change(view, { kind: "style", patch })).toThrow(
        expect.objectContaining({ code: "InvalidInput" }),
      );
    expect(() => service.change(view, { kind: "delete" })).toThrow(
      expect.objectContaining({ code: "Unsupported" }),
    );
    expect(() => service.previewSize(view, Infinity)).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    service.previewSize(view, 60);
    service.pickColorFromPage(view, "fill");
    const old = view;
    host.changeViewDocument("v", "other");
    expect(preview).toHaveBeenLastCalledWith("v", null);
    pagePick?.("#abcdef");
    expect(callbacks.onTextStyle).not.toHaveBeenCalled();
    expect(() => service.read(old)).toThrow(expect.objectContaining({ code: "StaleContext" }));
    await host.dispose();
  });
});
