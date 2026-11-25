import { describe, expect, it, vi } from "vitest";
import { PluginHost } from "../../src/plugin-host/host";
import {
  assistanceProvider,
  pickerProvider,
  type PickerPorts,
} from "../../src/plugin-host/pickers";
import { CommandRegistry } from "../../src/plugin-host/commands";
import { PageActionRegistry } from "../../src/plugin-host/page-actions";
import { ToolbarRegistry, uiProvider } from "../../src/plugin-host/ui";
import type { ToolPorts } from "../../src/plugin-host/tools";
import { insertionPlugin } from "../../src/plugins/insertion";
import { assistancePlugin } from "../../src/plugins/assistance";
import type { AssistanceService, Control, PickerService, ViewContext } from "../../src/sdk";

async function setup() {
  const toolbar = new ToolbarRegistry();
  const opened: Parameters<ToolPorts["openOptions"]>[0][] = [];
  const dispose = vi.fn();
  const openOptions: ToolPorts["openOptions"] = (options) => {
    opened.push(options);
    return { dispose };
  };
  const notice = vi.fn();
  const actions = new PageActionRegistry(() => null, notice, undefined, openOptions);
  const ports: PickerPorts = {
    ready: () => true,
    imageSources: (_view, pdf) =>
      pdf
        ? [
            { id: "files", label: "From files", icon: "file", enabled: true },
            { id: "vault", label: "From vault", icon: "folder", enabled: true },
          ]
        : [
            { id: "photos", label: "Photos", icon: "image", enabled: true },
            { id: "scan", label: "Scan", icon: "scan", enabled: true },
          ],
    insertImage: vi.fn(),
    symbols: [{ label: "Math", symbols: ["+", "∑"] }],
    placeSymbol: vi.fn(async () => {}),
    practiceSymbols: vi.fn(async () => {}),
    openSymbolWindow: vi.fn(),
  };
  const ai = {
    read: () => ({
      keyFolded: true,
      items: [
        {
          id: "check-words",
          label: "Check words",
          icon: "check",
          enabled: true,
          on: false,
          section: "device" as const,
          reason: "Underline uncertain words",
        },
        { id: "ask", label: "Ask", icon: "sparkles", enabled: true },
        { id: "generate", label: "Generate", icon: "image", enabled: false, reason: "Needs a key" },
      ],
    }),
    run: vi.fn(),
    toggle: vi.fn(async () => {}),
  };
  let pickers!: PickerService, assistance!: AssistanceService, view!: ViewContext;
  const report = vi.fn();
  const host = new PluginHost({
    definitions: [
      insertionPlugin(),
      assistancePlugin(),
      {
        manifest: {
          id: "probe",
          name: "Probe",
          version: "1.0.0",
          api: "^0.1.0",
          capabilities: ["pickers", "assistance"],
        },
        create: () => ({
          activate: (context) => {
            pickers = context.service("pickers");
            assistance = context.service("assistance");
            context.onView((current) => {
              view = current;
            });
          },
        }),
      },
    ],
    services: {
      ui: uiProvider({
        toolbar,
        commands: new CommandRegistry({ add: vi.fn(), remove: vi.fn() }, () => null),
        dialogs: { open: () => ({ dispose: vi.fn() }) },
        notice,
        openOptions,
        pageActions: actions,
      }),
      pickers: pickerProvider(ports),
      assistance: assistanceProvider(ai),
    },
    report,
  });
  await host.start();
  host.openView("v", "document");
  return {
    host,
    toolbar,
    opened,
    ports,
    ai,
    dispose,
    report,
    get view() {
      return view;
    },
    get pickers() {
      return pickers;
    },
    get assistance() {
      return assistance;
    },
  };
}

function control<K extends Control["kind"]>(
  items: readonly Control[],
  kind: K,
): Extract<Control, { kind: K }> {
  const found = items.find((item): item is Extract<Control, { kind: K }> => item.kind === kind);
  if (!found) throw new Error(`Missing ${kind}`);
  return found;
}

describe("production picker plugins", () => {
  it("preserves image/PDF sources, symbols and the movable window", async () => {
    const s = await setup();
    s.toolbar.get("insertion/pdf")!.run("v");
    const pdf = control(s.opened.at(-1)!.controls, "menu-list");
    expect(pdf.groups[0]!.items.map((item) => item.label)).toEqual(["From files", "From vault"]);
    pdf.run("vault");
    expect(s.ports.insertImage).toHaveBeenLastCalledWith("v", true, "vault");
    s.toolbar.get("insertion/image")!.run("v");
    control(s.opened.at(-1)!.controls, "menu-list").run("scan");
    expect(s.ports.insertImage).toHaveBeenLastCalledWith("v", false, "scan");
    expect(s.toolbar.get("insertion/stickers")).toBeUndefined();
    expect(s.toolbar.get("insertion/sticky-notes")).toBeUndefined();
    s.toolbar.get("insertion/math-symbols")!.run("v");
    const symbols = control(s.opened.at(-1)!.controls, "symbol-grid");
    expect(symbols.groups).toEqual(s.ports.symbols);
    await symbols.place("∑", { x: 120, y: 80 });
    await symbols.practice();
    await control(s.opened.at(-1)!.controls, "action").run();
    expect(s.ports.placeSymbol).toHaveBeenCalledWith("v", "∑", { x: 120, y: 80 });
    expect(s.ports.practiceSymbols).toHaveBeenCalledWith("v");
    expect(s.ports.openSymbolWindow).toHaveBeenCalledWith("v");
    await s.host.disable("insertion");
    expect(s.toolbar.get("insertion/pdf")).toBeUndefined();
    expect(s.dispose).toHaveBeenCalled();
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("keeps AI sections, reasons, folded key actions and repeated word-check toggles", async () => {
    const s = await setup();
    s.toolbar.get("assistance/button")!.run("v");
    const menu = control(s.opened.at(-1)!.controls, "menu-list");
    expect(menu.groups.map((group) => group.label)).toEqual([
      "Handwriting · on this device",
      "With your own AI key",
    ]);
    expect(menu.groups[1]!.folded).toBe(true);
    expect(menu.groups[1]!.items[1]!.reason).toBe("Needs a key");
    await menu.toggle!("check-words", true);
    await menu.toggle!("check-words", false);
    menu.run("ask");
    expect(s.ai.toggle.mock.calls).toEqual([
      ["v", "check-words", true],
      ["v", "check-words", false],
    ]);
    expect(s.ai.run).toHaveBeenCalledWith("v", "ask");
    expect(() => s.assistance.run(s.view, "generate")).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    await s.host.dispose();
  });

  it("rejects invalid and stale operations without editing or exposing mutable host snapshots", async () => {
    const s = await setup();
    expect(() => s.pickers.placeSymbol(s.view, "not-a-symbol", null)).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    expect(() => s.pickers.insertImage(s.view, true, "scan")).toThrow(
      expect.objectContaining({ code: "InvalidInput" }),
    );
    const old = s.view;
    s.host.changeViewDocument("v", "another");
    expect(() => s.pickers.symbols(old)).toThrow(expect.objectContaining({ code: "StaleContext" }));
    expect(() => s.assistance.run(old, "ask")).toThrow(
      expect.objectContaining({ code: "StaleContext" }),
    );
    expect(s.ports.placeSymbol).not.toHaveBeenCalled();
    await s.host.dispose();
  });
});
