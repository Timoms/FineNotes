import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { renderControls } = await import("../../src/ui/plugin-dialog");
const { PluginHost } = await import("../../src/plugin-host/host");
const { CommandRegistry, RESERVED_COMMAND_ALIASES } =
  await import("../../src/plugin-host/commands");
const { ToolbarRegistry, uiProvider } = await import("../../src/plugin-host/ui");
const { PageActionRegistry } = await import("../../src/plugin-host/page-actions");
const { documentProvider } = await import("../../src/plugin-host/document");
const { preferenceProvider } = await import("../../src/plugin-host/preferences");
const { templateProvider } = await import("../../src/plugin-host/templates");
const { pageTemplatesPlugin } = await import("../../src/plugins/page-templates");

import type { DialogPort } from "../../src/plugin-host/ui";
import type { ToolPorts } from "../../src/plugin-host/tools";
import type {
  HostLibraryPaper,
  HostTemplateBrowserOptions,
  TemplatePorts,
} from "../../src/plugin-host/templates";
import type {
  Control,
  PluginDefinition,
  PreferenceService,
  TemplatePaperStyle,
  TemplateService,
  TemplateSize,
  ViewContext,
} from "../../src/sdk";

type Info = string | { cls?: string; text?: string; attr?: Record<string, string> };
class Element extends FakeEl {
  override attrs: Record<string, string> = {};
  override createEl(tag: string, info?: Info): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [key, value] of Object.entries(info.attr)) child.setAttribute(key, value);
    }
    this.append(child);
    return child;
  }
  override setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
}

const CATALOGUE = {
  paperColors: [
    { id: "white", label: "White", paper: "#ffffff" },
    { id: "yellow", label: "Yellow", paper: "#fdf6e3" },
  ],
  paperSwatches: [
    { label: "White", color: "#ffffff" },
    { label: "Cream", color: "#fdf6e3" },
  ],
  ruleSwatches: [
    { label: "Template's own", color: null },
    { label: "Blue", color: "#3366cc" },
  ],
  spacingSteps: [
    { label: "S", k: 0.75 },
    { label: "M", k: 1 },
    { label: "L", k: 1.5 },
  ],
};

const MY_PAPER: HostLibraryPaper = {
  id: "Templates/grid.pdf#1",
  name: "grid",
  file: "Templates/grid.pdf",
  entry: { path: "Templates/grid.pdf", page: 1 },
};

async function setup(options: { extra?: PluginDefinition[] } = {}) {
  const toolbar = new ToolbarRegistry();
  const opened: Parameters<ToolPorts["openOptions"]>[0][] = [];
  const openOptions: ToolPorts["openOptions"] = (menu) => {
    opened.push(menu);
    return { dispose: vi.fn() };
  };
  const dialogs: Parameters<DialogPort["open"]>[0][] = [];
  const dialogDispose = vi.fn();
  const notice = vi.fn();
  const page = {
    id: "page",
    index: 0,
    count: 2,
    canAdd: true,
    canChangeTemplate: true,
    canChangeCover: false,
    canReorder: true,
    canDuplicate: true,
    bookmarked: false,
    canBookmark: true,
    tabbed: false,
    canTab: true,
  };
  const actions = new PageActionRegistry(
    (_view, _epoch, index) => (index === page.index ? page : null),
    notice,
    undefined,
    openOptions,
  );
  const add = vi.fn();
  let coverColor = "#123456",
    coverDesign = "cover-gradient";
  const preview = (id: string) => ({ id, label: id, image: "data:image/png;base64,AAAA" });
  const coverChange = vi.fn((id: string, color: string) => {
    coverDesign = id;
    coverColor = color;
  });
  const browser = {
    repaint: vi.fn(),
    show: vi.fn(),
    reveal: vi.fn(),
    dispose: vi.fn(),
  };
  let browserOptions: HostTemplateBrowserOptions | null = null;
  const commandPort = { add: vi.fn(), remove: vi.fn() };
  const commands = new CommandRegistry(commandPort, () => "v");
  const ports = {
    ready: vi.fn(() => true),
    catalogue: CATALOGUE,
    rulings: ["blank", "lined", "squared"],
    sizeIds: ["a4", "letter"],
    recent: vi.fn(() => ({ choices: [preview("current"), preview("recent")], add })),
    start: vi.fn(() => ({
      paper: { ruling: "lined", color: "white", style: { rule: "#3366cc" } },
      size: { sizeId: "keep", landscape: false },
      keepSize: true,
    })),
    paperControls: vi.fn(),
    browser: vi.fn(
      (
        _view: string,
        _epoch: number,
        _page: string,
        _element: HTMLElement,
        given: HostTemplateBrowserOptions,
      ) => {
        browserOptions = given;
        return browser;
      },
    ),
    apply: vi.fn(async () => {}),
    cover: vi.fn(() => ({
      read: () => ({
        choices: [preview("cover-gradient"), preview("cover-orb")],
        selected: coverDesign,
        color: coverColor,
        colors: [{ label: "Blue", color: "#123456" }],
      }),
      change: coverChange,
    })),
    savePage: vi.fn<TemplatePorts["savePage"]>(async () => {}),
    saveNotebook: vi.fn(async () => {}),
    openGallery: vi.fn(async () => {}),
    share: vi.fn(async () => {}),
    newNotebookFromTemplate: vi.fn(),
  } satisfies TemplatePorts;
  const settings: Record<string, unknown> = {
    templateFolder: "Paper",
    templateGalleryUrl: "https://example.com/index.json",
  };
  const report = vi.fn();
  const host = new PluginHost({
    definitions: [pageTemplatesPlugin(), ...(options.extra ?? [])],
    services: {
      ui: uiProvider({
        toolbar,
        commands,
        dialogs: {
          open: (dialog) => {
            dialogs.push(dialog);
            return { dispose: dialogDispose };
          },
        },
        notice,
        openOptions,
        pageActions: actions,
      }),
      document: documentProvider({
        currentPage: () => page,
        setPageBookmark: () => null,
        copyPageLink: () => null,
        setPageTab: () => null,
        clearPage: () => null,
        movePage: () => null,
        duplicatePage: () => null,
        deletePage: () => null,
        assertPageEditable: () => null,
        setPageTitle: () => null,
        setSectionTitle: () => null,
      }),
      templates: templateProvider(ports),
      commands: commands.provider,
      preferences: preferenceProvider({
        read: (key) => settings[key],
        write: vi.fn(async () => {}),
      }),
    },
    report,
  });
  await host.start();
  host.openView("v", "document");
  return {
    host,
    toolbar,
    actions,
    opened,
    dialogs,
    dialogDispose,
    ports,
    page,
    add,
    browser,
    get browserOptions() {
      return browserOptions!;
    },
    commands,
    commandPort,
    notice,
    report,
    coverChange,
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

function control<K extends Control["kind"]>(
  items: readonly Control[],
  kind: K,
): Extract<Control, { kind: K }> {
  const found = items.find((item): item is Extract<Control, { kind: K }> => item.kind === kind);
  if (!found) throw new Error(`Missing ${kind}`);
  return found;
}

/** Draw the last dialog's mount, as the plugin dialog does. */
function drawDialog(s: Setup) {
  const dialog = s.dialogs.at(-1)!;
  expect(dialog.controls.map((item) => item.kind)).toEqual(["mount"]);
  const root = new Element();
  const cleanups: (() => void)[] = [];
  const close = vi.fn(() => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  });
  renderControls(root as unknown as HTMLElement, dialog.controls, {
    app: {} as never,
    owner: {} as never,
    guard: dialog.guard,
    close,
    cleanup: (cleanup) => cleanups.push(cleanup),
  });
  const picker = root.find("finenotes-x-templates")!;
  const button = (text: string) =>
    picker.find("finenotes-x-templates-footer")!.children.find((child) => child.text === text)!;
  return { dialog, picker, close, button };
}

/** Open the full picker from the "Add page" menu. */
async function openFromMenu(s: Setup) {
  s.toolbar.get("page-templates/button")!.run("v");
  await control(s.opened.at(-1)!.controls, "action").run();
  return drawDialog(s);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const stubFrames = () =>
  vi.stubGlobal("window", {
    requestAnimationFrame: (run: () => void) => {
      run();
      return 1;
    },
    cancelAnimationFrame: vi.fn(),
  });

describe("page templates plugin", () => {
  it("owns toolbar/sidebar template and cover controls, preserving insertion positions and actual invokers", async () => {
    stubFrames();
    const s = await setup();
    s.toolbar.get("page-templates/button")!.run("v");
    const menu = s.opened.at(-1)!.controls;
    control(menu, "option-choices").change("last");
    control(menu, "preview-choices").change("recent");
    expect(s.add).toHaveBeenCalledWith("recent", "last");
    await control(menu, "action").run();
    expect(s.dialogs.at(-1)).toMatchObject({ title: "Paper", width: "wide" });
    expect(s.ports.start).toHaveBeenLastCalledWith("v", 0, "page", {
      mode: "add",
      position: "last",
    });
    const anchor = {} as HTMLElement;
    s.actions
      .items("v", 0)
      .find((action) => action.id === "page-templates/add-before")!
      .run(anchor);
    expect(s.opened.at(-1)!.invoker).toBe(anchor);
    control(s.opened.at(-1)!.controls, "preview-choices").change("current");
    expect(s.add).toHaveBeenLastCalledWith("current", "before");
    s.actions
      .items("v", 0)
      .find((action) => action.slot === "add-page")!
      .run(anchor);
    expect(control(s.opened.at(-1)!.controls, "option-choices").read()).toEqual(["last"]);
    s.page.canChangeCover = true;
    s.page.canChangeTemplate = false;
    s.actions
      .items("v", 0)
      .find((action) => action.id === "page-templates/cover")!
      .run(anchor);
    const cover = s.opened.at(-1)!.controls;
    control(cover, "preview-choices").change("cover-orb");
    control(cover, "swatches").change("#abcdef");
    expect(s.coverChange).toHaveBeenLastCalledWith("cover-orb", "#abcdef");
    s.toolbar.get("page-templates/change")!.run("v");
    expect(s.opened.at(-1)!.title).toBe("Change cover");
    const oldAction = s.actions
      .items("v", 0)
      .find((action) => action.id === "page-templates/add-before")!;
    const count = s.opened.length;
    s.page.index = 1;
    oldAction.run(anchor);
    expect(s.opened).toHaveLength(count);
    expect(s.notice).toHaveBeenCalledWith(expect.stringContaining("page has moved"));
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("opens the change-template picker from the toolbar and the page sidebar", async () => {
    stubFrames();
    const s = await setup();
    s.toolbar.get("page-templates/change")!.run("v");
    expect(s.dialogs.at(-1)).toMatchObject({ title: "Change template", width: "wide" });
    s.actions
      .items("v", 0)
      .find((action) => action.id === "page-templates/change-template")!
      .run({} as HTMLElement);
    expect(s.dialogs).toHaveLength(2);
    expect(s.ports.start).toHaveBeenLastCalledWith("v", 0, "page", { mode: "change" });
    const { button } = drawDialog(s);
    button("Apply").dispatch("click");
    await Promise.resolve();
    expect(s.ports.apply).toHaveBeenLastCalledWith(
      "v",
      0,
      "page",
      { mode: "change" },
      {
        kind: "paper",
        paper: { ruling: "lined", color: "white", style: { rule: "#3366cc" } },
        size: { sizeId: "keep", landscape: false },
      },
    );
    await s.host.dispose();
  });

  it("opens no picker when the host refuses the page", async () => {
    const s = await setup();
    s.ports.start.mockReturnValueOnce(null as never);
    s.toolbar.get("page-templates/change")!.run("v");
    expect(s.dialogs).toHaveLength(0);
    await s.host.dispose();
  });

  it("draws the full picker: size controls, style rows, the browser, Cancel and Apply", async () => {
    stubFrames();
    const s = await setup();
    const { picker, close, button } = await openFromMenu(s);
    expect(picker.find("finenotes-x-templates-controls")).toBeDefined();
    const controls = s.ports.paperControls.mock.calls[0]![2];
    expect(controls).toMatchObject({
      keepSize: true,
      size: { sizeId: "keep", landscape: false },
      color: "white",
    });
    expect(s.browserOptions.selected).toBe("lined");
    expect(s.browser.reveal).toHaveBeenCalled();
    expect(s.browser.repaint).toHaveBeenLastCalledWith(
      { color: "white", style: { rule: "#3366cc" } },
      { sizeId: "keep", landscape: false },
    );

    const rows = picker.findAll("finenotes-x-paper-style-row");
    expect(rows.map((row) => row.children[0]!.text)).toEqual(["Paper", "Lines", "Spacing"]);
    const paperSwatches = rows[0]!.findAll("finenotes-x-paper-swatch");
    // The shown paper is the paper colour's fill until a swatch is picked.
    expect(paperSwatches[0]!.hasClass("is-active")).toBe(true);
    paperSwatches[1]!.dispatch("click");
    expect(s.browser.repaint).toHaveBeenLastCalledWith(
      { color: "white", style: { rule: "#3366cc", paper: "#fdf6e3" } },
      { sizeId: "keep", landscape: false },
    );
    // "Template's own" lines drop the custom rule colour.
    picker
      .findAll("finenotes-x-paper-style-row")[1]!
      .find("finenotes-x-paper-swatch")!
      .dispatch("click");
    const large = picker
      .findAll("finenotes-x-paper-style-row")[2]!
      .findAll("clickable-icon")
      .find((step) => step.text === "L")!;
    large.dispatch("click");
    expect(s.browser.repaint).toHaveBeenLastCalledWith(
      { color: "white", style: { paper: "#fdf6e3", spacing: 1.5 } },
      { sizeId: "keep", landscape: false },
    );

    // A paper colour from the list replaces a custom paper colour.
    controls.onChange({ size: { sizeId: "a4", landscape: true }, color: "yellow" });
    expect(s.browser.repaint).toHaveBeenLastCalledWith(
      { color: "yellow", style: { spacing: 1.5 } },
      { sizeId: "a4", landscape: true },
    );

    s.browserOptions.onSelect({ kind: "built-in", ruling: "squared" });
    expect(s.browser.show).toHaveBeenLastCalledWith({ kind: "built-in", ruling: "squared" });
    button("Apply").dispatch("click");
    await Promise.resolve();
    expect(close).toHaveBeenCalled();
    expect(s.browser.dispose).toHaveBeenCalled();
    expect(s.ports.apply).toHaveBeenLastCalledWith(
      "v",
      0,
      "page",
      { mode: "add", position: "after" },
      {
        kind: "paper",
        paper: { ruling: "squared", color: "yellow", style: { spacing: 1.5 } },
        size: { sizeId: "a4", landscape: true },
      },
    );
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("applies a paper from My templates on double tap and forgets it when its file is removed", async () => {
    stubFrames();
    const s = await setup();
    await openFromMenu(s);
    s.browserOptions.onSelect({ kind: "library", paper: MY_PAPER });
    expect(s.browser.show).toHaveBeenLastCalledWith({ kind: "library", entry: MY_PAPER.entry });
    s.browserOptions.onRemoved(MY_PAPER.file);
    expect(s.browser.show).toHaveBeenLastCalledWith({ kind: "built-in", ruling: "lined" });

    const second = await openFromMenu(s);
    s.browserOptions.onActivate({ kind: "library", paper: MY_PAPER });
    await Promise.resolve();
    expect(second.close).toHaveBeenCalled();
    expect(s.ports.apply).toHaveBeenLastCalledWith(
      "v",
      0,
      "page",
      { mode: "add", position: "after" },
      { kind: "library", entry: MY_PAPER.entry },
    );
    await s.host.dispose();
  });

  it("cancels without editing", async () => {
    stubFrames();
    const s = await setup();
    const { button, close } = await openFromMenu(s);
    button("Cancel").dispatch("click");
    expect(close).toHaveBeenCalled();
    expect(s.browser.dispose).toHaveBeenCalled();
    expect(s.ports.apply).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("keeps the template commands' Obsidian ids", async () => {
    const s = await setup();
    const ids = s.commandPort.add.mock.calls.map(([command]) => command.id);
    expect(ids).toEqual([
      "save-as-template",
      "save-page-as-template",
      "new-from-template",
      "template-gallery",
      "share-template",
    ]);
    for (const id of ids) expect(RESERVED_COMMAND_ALIASES[id]).toMatch(/^page-templates\//);
    s.commands.execute("page-templates/save-notebook", "v");
    s.commands.execute("page-templates/save-page", "v");
    s.commands.execute("page-templates/new-notebook", null);
    s.commands.execute("page-templates/gallery", null);
    s.commands.execute("page-templates/share", null);
    await Promise.resolve();
    expect(s.ports.saveNotebook).toHaveBeenCalledWith("v");
    expect(s.ports.savePage).toHaveBeenCalledWith("v", 0, "page", expect.any(Function));
    const current = s.ports.savePage.mock.calls[0][3];
    expect(current()).toBe(true);
    expect(s.ports.newNotebookFromTemplate).toHaveBeenCalled();
    expect(s.ports.openGallery).toHaveBeenCalled();
    expect(s.ports.share).toHaveBeenCalled();
    // The notebook commands are offered only with a notebook open.
    expect(s.commands.isAvailable("page-templates/save-page", null)).toBe(false);
    expect(s.commands.isAvailable("page-templates/gallery", null)).toBe(true);
    await s.host.disable("page-templates");
    expect(current()).toBe(false);
    expect(s.commandPort.remove.mock.calls.map(([id]) => id)).toEqual(expect.arrayContaining(ids));
    await s.host.dispose();
  });

  it("saves the shown page as a template from the toolbar's legacy save-template item", async () => {
    const s = await setup();
    const item = s.toolbar.get("page-templates/save-page-button")!;
    expect(item.legacyToolbarId).toBe("save-template");
    expect(item.hideInPractice).toBe(true);
    item.run("v");
    await Promise.resolve();
    expect(s.ports.savePage).toHaveBeenCalledWith("v", 0, "page", expect.any(Function));
    await s.host.dispose();
  });

  it("closes its picker and releases the browser when the plugin stops", async () => {
    stubFrames();
    const s = await setup();
    await openFromMenu(s);
    await s.host.disable("page-templates");
    expect(s.dialogDispose).toHaveBeenCalled();
    expect(s.browser.dispose).toHaveBeenCalled();
    expect(s.toolbar.get("page-templates/button")).toBeUndefined();
    await s.host.enable("page-templates");
    expect(s.toolbar.get("page-templates/button")).toBeDefined();
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });
});

describe("templates capability", () => {
  async function probe() {
    let templates!: TemplateService, view!: ViewContext;
    const s = await setup({
      extra: [
        {
          manifest: {
            id: "probe",
            name: "Probe",
            version: "1.0.0",
            api: "^0.2.0",
            capabilities: ["templates", "preferences"],
          },
          create: () => ({
            activate: (context) => {
              templates = context.service("templates");
              context.onView((current) => {
                view = current;
              });
            },
          }),
        },
      ],
    });
    return {
      s,
      get templates() {
        return templates;
      },
      get view() {
        return view;
      },
    };
  }
  const element = {} as HTMLElement;
  const invalid = expect.objectContaining({ code: "InvalidInput" });
  const browserOptions = {
    selected: "lined",
    onSelect: vi.fn(),
    onActivate: vi.fn(),
    onRemoved: vi.fn(),
  };

  it("rejects unknown recent templates and stale views", async () => {
    const p = await probe();
    const recent = p.templates.recent(p.view, "page");
    expect(() => recent.add("unknown", "after")).toThrow(invalid);
    expect(() => recent.add("current", "middle" as never)).toThrow(invalid);
    p.s.host.changeViewDocument("v", "another");
    expect(() => recent.add("current", "after")).toThrow(
      expect.objectContaining({ code: "StaleContext" }),
    );
    expect(p.s.add).not.toHaveBeenCalled();
    await p.s.host.dispose();
  });

  it("refuses a view without an editable notebook", async () => {
    const p = await probe();
    p.s.ports.ready.mockReturnValue(false);
    expect(() => p.templates.cover(p.view, "page")).toThrow(
      expect.objectContaining({ code: "Unsupported" }),
    );
    await p.s.host.dispose();
  });

  it("checks papers, styles, sizes and targets before the host edits", async () => {
    const p = await probe();
    const paper = { ruling: "lined", color: "white", style: {} as TemplatePaperStyle };
    const size: TemplateSize = { sizeId: "a4", landscape: false };
    const apply = (choice: unknown, target: unknown = { mode: "change" }) =>
      p.templates.apply(p.view, "page", target as never, choice as never);
    await expect(apply({ kind: "paper", paper: { ...paper, ruling: "x" }, size })).rejects.toEqual(
      invalid,
    );
    await expect(apply({ kind: "paper", paper: { ...paper, color: "red" }, size })).rejects.toEqual(
      invalid,
    );
    await expect(
      apply({ kind: "paper", paper: { ...paper, style: { paper: "red" } }, size }),
    ).rejects.toEqual(invalid);
    await expect(
      apply({ kind: "paper", paper: { ...paper, style: { spacing: 7 } }, size }),
    ).rejects.toEqual(invalid);
    await expect(
      apply({ kind: "paper", paper: { ...paper, style: { margins: 1 } }, size }),
    ).rejects.toEqual(invalid);
    await expect(
      apply({ kind: "paper", paper, size: { sizeId: "a0", landscape: false } }),
    ).rejects.toEqual(invalid);
    await expect(apply({ kind: "paper", paper, size }, { mode: "add" })).rejects.toEqual(invalid);
    await expect(apply({ kind: "pdf" })).rejects.toEqual(invalid);
    // A library paper the host never handed out is refused.
    await expect(
      apply({ kind: "library", paper: { id: MY_PAPER.id, name: "grid", file: MY_PAPER.file } }),
    ).rejects.toEqual(invalid);
    expect(p.s.ports.apply).not.toHaveBeenCalled();

    await apply({ kind: "paper", paper: { ...paper, style: { rule: "#AABBCC" } }, size });
    expect(p.s.ports.apply).toHaveBeenLastCalledWith(
      "v",
      0,
      "page",
      { mode: "change" },
      { kind: "paper", paper: { ...paper, style: { rule: "#aabbcc" } }, size },
    );
    expect(() =>
      p.templates.paperControls(p.view, element, {
        size: { sizeId: "keep", landscape: false },
        color: "white",
        keepSize: false,
        onChange: vi.fn(),
      }),
    ).toThrow(invalid);
    await p.s.host.dispose();
  });

  it("hands out frozen library papers and only accepts those back", async () => {
    const p = await probe();
    const onSelect = vi.fn();
    const browser = p.templates.browser(p.view, "page", element, { ...browserOptions, onSelect });
    p.s.browserOptions.onSelect({ kind: "library", paper: MY_PAPER });
    const handed = onSelect.mock.calls[0]![0].paper;
    expect(handed).toEqual({ id: MY_PAPER.id, name: "grid", file: MY_PAPER.file });
    expect(Object.isFrozen(handed)).toBe(true);
    expect("entry" in handed).toBe(false);
    browser.show({ kind: "library", paper: handed });
    expect(p.s.browser.show).toHaveBeenLastCalledWith({ kind: "library", entry: MY_PAPER.entry });
    expect(() => browser.show({ kind: "library", paper: { ...handed } })).toThrow(invalid);
    expect(() => browser.show({ kind: "built-in", ruling: "dots" })).toThrow(invalid);
    expect(() =>
      browser.repaint({ color: "white", style: { rule: "blue" } }, null as never),
    ).toThrow(invalid);
    expect(() =>
      p.templates.browser(p.view, "page", element, { ...browserOptions, selected: "nope" }),
    ).toThrow(invalid);
    await p.templates.apply(
      p.view,
      "page",
      { mode: "add", position: "before" },
      {
        kind: "library",
        paper: handed,
      },
    );
    expect(p.s.ports.apply).toHaveBeenLastCalledWith(
      "v",
      0,
      "page",
      { mode: "add", position: "before" },
      { kind: "library", entry: MY_PAPER.entry },
    );
    browser.dispose();
    expect(p.s.browser.dispose).toHaveBeenCalledTimes(1);
    await p.s.host.dispose();
  });

  it("drops a plugin's browser when the plugin stops, and contains a throwing callback", async () => {
    const p = await probe();
    const onSelect = vi.fn(() => {
      throw new Error("plugin bug");
    });
    p.templates.browser(p.view, "page", element, { ...browserOptions, onSelect });
    expect(() => p.s.browserOptions.onSelect({ kind: "built-in", ruling: "blank" })).not.toThrow();
    expect(p.s.report).toHaveBeenCalled();
    await p.s.host.disable("probe");
    expect(p.s.browser.dispose).toHaveBeenCalledTimes(1);
    await p.s.host.dispose();
  });

  it("returns copies of the catalogue and the start", async () => {
    const p = await probe();
    const catalogue = p.templates.catalogue();
    (catalogue.paperColors as unknown as { label: string }[])[0]!.label = "Changed";
    expect(CATALOGUE.paperColors[0]!.label).toBe("White");
    const start = p.templates.start(p.view, "page", { mode: "add", position: "after" })!;
    start.paper.style.rule = "#000000";
    expect(p.templates.start(p.view, "page", { mode: "change" })!.paper.style.rule).toBe("#3366cc");
    expect(() => p.templates.start(p.view, "page", { mode: "move" } as never)).toThrow(invalid);
    await p.s.host.dispose();
  });
});

describe("template preferences", () => {
  it("lets only the page templates plugin edit its folder and gallery address", async () => {
    const settings: Record<string, unknown> = { templateFolder: "Paper", templateGalleryUrl: 7 };
    const write = vi.fn(async () => {});
    const services: PreferenceService[] = [];
    const reader = (id: string): PluginDefinition => ({
      manifest: { id, name: id, version: "1.0.0", api: "^0.2.0", capabilities: ["preferences"] },
      create: () => ({
        activate: (context) => {
          services.push(context.service("preferences"));
        },
      }),
    });
    const host = new PluginHost({
      definitions: [reader("page-templates"), reader("other")],
      services: { preferences: preferenceProvider({ read: (key) => settings[key], write }) },
      report: vi.fn(),
    });
    await host.start();
    const [templates, other] = services;
    expect(templates!.get("templateFolder")).toBe("Paper");
    expect(templates!.get("templateGalleryUrl")).toBe("");
    await templates!.set("templateFolder", "Elsewhere");
    expect(write).toHaveBeenCalledWith("templateFolder", "Elsewhere");
    expect(() => other!.get("templateFolder")).toThrow(
      expect.objectContaining({ code: "PermissionDenied" }),
    );
    await expect(other!.set("templateFolder", "Elsewhere")).rejects.toMatchObject({
      code: "PermissionDenied",
    });
    await host.dispose();
  });
});
