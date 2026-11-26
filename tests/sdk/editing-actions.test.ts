import { describe, expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import { EditingActionsRegistry } from "../../src/plugin-host/editing-actions";
import { uiProvider, type UiPorts } from "../../src/plugin-host/ui";
import { contentProvider, type ContentPorts } from "../../src/plugin-host/content";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { imagesPlugin } from "../../src/plugins/images";
import type { EditingOperation, EditingState, PluginDefinition } from "../../src/sdk";

function setup(definition: PluginDefinition = imagesPlugin()) {
  const registry = new EditingActionsRegistry();
  const commands = new CommandRegistry({ add() {}, remove() {} }, () => "view");
  let isCurrent: (() => boolean) | undefined;
  let closed: (() => void) | undefined;
  const dispose = vi.fn();
  const host = new PluginHost({
    definitions: [definition],
    services: {
      ui: uiProvider({ editingActions: registry } as unknown as UiPorts),
      commands: commands.provider,
      content: contentProvider({
        ready: () => true,
        openScanner: (_view: string, current: () => boolean, done: () => void) => {
          isCurrent = current;
          closed = done;
          return { dispose };
        },
      } as unknown as ContentPorts),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  host.openView("view", "doc");
  return {
    registry,
    host,
    commands,
    dispose,
    current: () => isCurrent?.(),
    close: () => closed?.(),
  };
}

const state: EditingState = {
  kind: "image",
  front: false,
  opacity: 0.75,
  canFront: true,
  canBack: false,
  canPaste: false,
};
const names: EditingOperation[] = [
  "crop",
  "cut",
  "copy",
  "duplicate",
  "paste",
  "front",
  "back",
  "lock",
  "flip-x",
  "flip-y",
  "in-front",
  "opacity-1",
  "opacity-0.75",
  "opacity-0.5",
  "opacity-0.25",
  "delete",
];

describe("content menu and scanner contracts", () => {
  it("preserves image controls, refuses stale targets and revokes retained menus on disable", async () => {
    const h = setup();
    await h.host.start();
    expect(h.host.status("images")?.state).toBe("active");
    const calls: string[] = [];
    const operations = Object.fromEntries(names.map((name) => [name, () => calls.push(name)]));
    let current = true;
    const actions = h.registry.actions("view", state, operations, () => current)!;
    expect(actions.map((action) => action.id)).toEqual([
      "crop",
      "cut",
      "copy",
      "duplicate",
      "paste",
      "front",
      "back",
      "lock",
      "crop-image",
      "flip-x",
      "flip-y",
      "in-front",
      "opacity-1",
      "opacity-0.75",
      "opacity-0.5",
      "opacity-0.25",
      "delete",
    ]);
    expect(actions.find((action) => action.id === "opacity-0.75")?.checked).toBe(true);
    actions.find((action) => action.id === "paste")!.run!();
    actions.find((action) => action.id === "back")!.run!();
    expect(calls).toEqual([]);
    actions.find((action) => action.id === "front")!.run!();
    expect(calls).toEqual(["front"]);
    current = false;
    actions[0]!.run!();
    expect(calls).toEqual(["front"]);
    current = true;
    await h.host.disable("images");
    actions[0]!.run!();
    expect(calls).toEqual(["front"]);
    expect(h.registry.actions("view", state, operations, () => true)).toBeNull();
    expect(h.host.liveResourceCount()).toBe(0);
    await h.host.dispose();
  });

  it("rejects operations not offered by the target and copies state", async () => {
    const h = setup({
      manifest: { id: "demo", name: "Demo", version: "1.0.0", api: "^0.1.0", capabilities: ["ui"] },
      create: () => ({
        activate(context) {
          context.service("ui").editingActions({
            id: "demo/menu",
            kind: "image",
            actions(snapshot) {
              if (snapshot.kind === "image") snapshot.opacity = 0;
              return [
                { id: "bad", operation: "delete", icon: "trash-2", label: "Delete", group: "edit" },
              ];
            },
          });
        },
      }),
    });
    await h.host.start();
    expect(h.registry.actions("view", state, {}, () => true)).toBeNull();
    expect(state.opacity).toBe(0.75);
    await h.host.dispose();
  });

  it("owns scan command and lifetime, closes on replacement and ignores late results", async () => {
    const h = setup();
    await h.host.start();
    h.commands.execute("images/scan", "view");
    expect(h.current()).toBe(true);
    h.host.changeViewDocument("view", "other");
    expect(h.current()).toBe(false);
    expect(h.dispose).toHaveBeenCalledOnce();
    h.commands.execute("images/scan", "view");
    expect(h.current()).toBe(true);
    h.close();
    expect(h.dispose).toHaveBeenCalledTimes(2);
    h.commands.execute("images/scan", "view");
    await h.host.disable("images");
    expect(h.current()).toBe(false);
    expect(h.dispose).toHaveBeenCalledTimes(3);
    expect(h.commands.isAvailable("images/scan", "view")).toBe(false);
    expect(h.host.liveResourceCount()).toBe(0);
    await h.host.dispose();
  });
});
