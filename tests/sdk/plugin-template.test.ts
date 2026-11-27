import { expect, it, vi } from "vitest";
import { examplePlugin } from "../../examples/plugin-template";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { PluginHost } from "../../src/plugin-host/host";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";

it("registers the example command and revokes retained callbacks on disable", async () => {
  let command!: { checkCallback(checking: boolean): boolean };
  const commands = new CommandRegistry(
    {
      add: (added) => {
        command = added;
      },
      remove: vi.fn(),
    },
    () => null,
  );
  const notice = vi.fn();
  const host = new PluginHost({
    definitions: [examplePlugin()],
    services: {
      commands: commands.provider,
      ui: uiProvider({
        toolbar: new ToolbarRegistry(),
        commands,
        dialogs: { open: () => ({ dispose() {} }) },
        notice,
      }),
    },
    report: (problem) => {
      throw problem.error;
    },
  });
  await host.start();
  expect(command.checkCallback(false)).toBe(true);
  expect(notice).toHaveBeenCalledWith("Hello from the example plugin.");
  await host.disable("example");
  expect(command.checkCallback(false)).toBe(false);
  expect(notice).toHaveBeenCalledOnce();
  await host.dispose();
});
