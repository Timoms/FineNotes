/**
 * The plugin entry (`src/main.ts`) as Obsidian sees it: what `onload`
 * registers, which view a file opens in, how saved settings load, and the
 * one-off notices and flows that live there (What's new, the Scribble tip,
 * consent before recognition, OpenRouter's one-click connect, the debug
 * overlay). Obsidian is the stand-in from `fake-obsidian.ts`; the dialogs and
 * the network are replaced where a test needs to answer for the user.
 *
 * Written to pin the behaviour of the entry as it stood at 0.9.0, before it
 * was rewritten, so that the rewrite is held to it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type FakeCommand,
  MarkdownView,
  Platform,
  TFile,
  TFolder,
  WorkspaceLeaf,
  addedIcons,
  notices,
  resetFakes,
  viewStateCalls,
} from "./fake-obsidian";

const CHANGELOG = [
  "# Changelog",
  "",
  "## [Unreleased]",
  "",
  "- Not out yet.",
  "",
  "## [0.9.0] - 2026-09-25",
  "",
  "- Nine.",
  "",
  "## [0.8.1] - 2026-09-24",
  "",
  "- Eight point one.",
  "",
  "## [0.8.0] - 2026-09-23",
  "",
  "- Eight.",
  "",
].join("\n");

const hooks = vi.hoisted(() => ({
  whatsNew: [] as string[],
  /** Dialogs SDK plugins opened: the title and the markdown they showed. */
  dialogs: [] as { title: string; markdown: string }[],
  confirmAnswer: true,
  confirms: 0,
  post: null as null | ((url: string, headers: unknown, body: unknown) => Promise<unknown>),
  posts: [] as { url: string; headers: unknown; body: unknown }[],
  imports: [] as { folder: string; ownFolder: boolean }[],
  importCloses: 0,
  welcomes: 0,
}));

vi.mock("obsidian", () => import("./fake-obsidian"));
vi.mock("../../CHANGELOG.md", () => ({ default: CHANGELOG }));
vi.mock("../../src/ui/whats-new-modal", () => ({
  WhatsNewModal: class {
    constructor(
      _app: unknown,
      private readonly markdown: string,
    ) {}
    open(): void {
      hooks.whatsNew.push(this.markdown);
    }
  },
}));
vi.mock("../../src/ui/plugin-dialog", () => ({
  obsidianDialogs: () => ({
    open: ({ title, controls }: { title: string; controls: { markdown?: string }[] }) => {
      hooks.dialogs.push({ title, markdown: controls.map((c) => c.markdown ?? "").join("\n") });
      return { dispose: () => undefined };
    },
  }),
}));
vi.mock("../../src/ui/confirm-modal", () => ({
  ConfirmModal: {
    confirm: (): Promise<boolean> => {
      hooks.confirms++;
      return Promise.resolve(hooks.confirmAnswer);
    },
  },
}));
vi.mock("../../src/view/import-notebook-modal", () => ({
  openImportNotebookModal: (
    _app: unknown,
    options: { folder: string; ownFolder: boolean; onClosed?: () => void },
  ) => {
    hooks.imports.push(options);
    return {
      close: () => {
        hooks.importCloses++;
        options.onClosed?.();
      },
    };
  },
}));
vi.mock("../../src/view/welcome-modal", () => ({
  WelcomeModal: class {
    open(): void {
      hooks.welcomes++;
    }
  },
}));
vi.mock("../../src/recognition/http", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  postJson: (url: string, headers: unknown, body: unknown): Promise<unknown> => {
    hooks.posts.push({ url, headers, body });
    if (!hooks.post) return Promise.reject(new Error("no network"));
    return hooks.post(url, headers, body);
  },
}));

const { default: GoodObsidianPlugin } = await import("../../src/main");
const { InkView } = await import("../../src/view/ink-view");
const { DEFAULT_SETTINGS } = await import("../../src/settings");
const { codeChallenge } = await import("../../src/recognition/openrouter-auth");

type Plugin = InstanceType<typeof GoodObsidianPlugin>;

/** The plugin as the fake base class exposes it, for reading what it registered. */
interface Registered {
  commands: FakeCommand[];
  views: Map<string, unknown>;
  protocolHandlers: Map<string, (params: Record<string, string>) => unknown>;
  ribbon: { icon: string; title: string; callback: () => unknown }[];
  statusBar: HTMLElement[];
  stored: unknown;
  saved: Record<string, unknown>[];
  unload(): void;
}

const INK = "finenotes-x-view";
const VERSION = "0.9.0";

// --- A fake app -----------------------------------------------------------------

interface FakeApp {
  workspace: {
    leaves: WorkspaceLeaf[];
    active: unknown;
    trigger(name: string, ...args: unknown[]): void;
    fireLayoutReady(): void;
  };
  vault: {
    created: { path: string; content: string }[];
    create(path: string, content: string): Promise<TFile>;
  };
  addFile(path: string, frontmatter?: Record<string, unknown>): TFile;
  secrets: Map<string, string>;
}

function fakeApp(
  keychain = true,
  local: Record<string, string> = {},
): FakeApp & Record<string, unknown> {
  const files = new Map<string, TFile>();
  const stored = new Map(Object.entries(local));
  const frontmatter = new Map<string, Record<string, unknown>>();
  const handlers = new Map<string, ((...args: unknown[]) => void)[]>();
  const ready: (() => void)[] = [];
  const secrets = new Map<string, string>();
  const created: { path: string; content: string }[] = [];
  const workspace = {
    leaves: [] as WorkspaceLeaf[],
    active: null as unknown,
    on(name: string, callback: (...args: unknown[]) => void) {
      handlers.set(name, [...(handlers.get(name) ?? []), callback]);
      return { name };
    },
    trigger(name: string, ...args: unknown[]) {
      for (const callback of handlers.get(name) ?? []) callback(...args);
    },
    onLayoutReady(callback: () => void) {
      ready.push(callback);
    },
    fireLayoutReady() {
      for (const callback of ready) callback();
    },
    getLeavesOfType(type: string) {
      return workspace.leaves.filter((leaf) => leaf.getViewState().type === type);
    },
    getActiveViewOfType(type: abstract new (...args: never[]) => unknown) {
      return workspace.active instanceof type ? workspace.active : null;
    },
    getActiveFile: () => null,
    getLeaf: () => new WorkspaceLeaf(),
    revealLeaf: () => Promise.resolve(),
  };
  const vault = {
    on: (name: string) => ({ name }),
    getAbstractFileByPath: (path: string) => files.get(path) ?? null,
    getFileByPath: (path: string) => files.get(path) ?? null,
    getMarkdownFiles: () => [...files.values()].filter((file) => file.extension === "md"),
    getFiles: () => [...files.values()],
    getRoot: () => ({
      path: "/",
      children: [...files.values()].filter((f) => !f.path.includes("/")),
    }),
    getFolderByPath: () => null,
    createFolder: () => Promise.resolve(),
    created,
    create(path: string, content: string) {
      created.push({ path, content });
      const file = new TFile(path);
      files.set(path, file);
      return Promise.resolve(file);
    },
  };
  return {
    workspace,
    vault,
    metadataCache: {
      getFileCache: (file: TFile) => {
        const fm = frontmatter.get(file.path);
        return fm ? { frontmatter: fm } : null;
      },
    },
    secretStorage: keychain
      ? {
          getSecret: (id: string) => secrets.get(id) ?? null,
          setSecret: (id: string, value: string) => {
            if (value) secrets.set(id, value);
            else secrets.delete(id);
          },
        }
      : undefined,
    secrets,
    loadLocalStorage: (key: string): unknown => stored.get(key) ?? null,
    saveLocalStorage: (key: string, value: string) => stored.set(key, value),
    addFile(path: string, fm?: Record<string, unknown>) {
      const file = new TFile(path);
      files.set(path, file);
      if (fm) frontmatter.set(path, fm);
      return file;
    },
  };
}

let app: ReturnType<typeof fakeApp>;
let plugin: Plugin;
let registered: Registered;
/** Every plugin a test loaded: a test that loads twice must not leave the first one running. */
const loadedPlugins: Registered[] = [];
let opened: string[];

async function flush(): Promise<void> {
  for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

async function load(
  stored: unknown = null,
  version = VERSION,
  keychain = true,
  local: Record<string, string> = {},
): Promise<void> {
  app = fakeApp(keychain, local);
  plugin = new GoodObsidianPlugin(
    app as never,
    {
      id: "goodobsidian",
      name: "GoodObsidian",
      version,
    } as never,
  );
  registered = plugin as unknown as Registered;
  loadedPlugins.push(registered);
  registered.stored = stored;
  await plugin.onload();
}

function command(id: string): FakeCommand {
  const found = registered.commands.find((c) => c.id === id);
  if (!found) throw new Error(`no command ${id}`);
  return found;
}

/** Whether a command is offered right now (the palette's "checking" call). */
function offered(id: string): boolean {
  const c = command(id);
  return c.checkCallback ? c.checkCallback(true) === true : true;
}

function run(id: string): void {
  const c = command(id);
  if (c.checkCallback) c.checkCallback(false);
  else c.callback?.();
}

/** An ink view without its DOM: an `InkView` whose members the test sets. */
function inkView(members: Record<string, unknown> = {}): InstanceType<typeof InkView> {
  const view = Object.create(InkView.prototype) as InstanceType<typeof InkView>;
  Object.defineProperty(view, "wordCheckListeners", { value: new Set(), configurable: true });
  Object.defineProperty(view, "wordCorrectionListeners", { value: new Set(), configurable: true });
  Object.defineProperty(view, "checkedWords", { value: new Map(), configurable: true });
  Object.defineProperty(view, "askChats", { value: new Map(), configurable: true });
  Object.defineProperty(view, "askFiles", { value: new Set(), configurable: true });
  for (const [key, value] of Object.entries(members)) {
    Object.defineProperty(view, key, { value, writable: true, configurable: true });
  }
  return view;
}

function markdownLeaf(file: TFile | null, extra: Record<string, unknown> = {}): WorkspaceLeaf {
  const leaf = new WorkspaceLeaf(app);
  const view = new MarkdownView(leaf);
  view.file = file;
  leaf.view = view;
  leaf.state = { type: "markdown", state: { file: file?.path, mode: "preview" }, ...extra };
  app.workspace.leaves.push(leaf);
  return leaf;
}

function inkLeaf(file: TFile, members: Record<string, unknown> = {}): WorkspaceLeaf {
  const leaf = new WorkspaceLeaf(app);
  leaf.view = inkView({ file, leaf, ...members });
  leaf.state = { type: INK, state: { file: file.path }, active: true };
  app.workspace.leaves.push(leaf);
  return leaf;
}

const openWindow = vi.fn();

beforeEach(() => {
  resetFakes();
  hooks.whatsNew.length = 0;
  hooks.dialogs.length = 0;
  hooks.confirmAnswer = true;
  hooks.confirms = 0;
  hooks.post = null;
  hooks.posts.length = 0;
  hooks.welcomes = 0;
  hooks.importCloses = 0;
  opened = hooks.whatsNew;
  openWindow.mockReset();
  vi.stubGlobal("window", Object.assign(Object.create(globalThis) as object, { open: openWindow }));
});

afterEach(() => {
  for (const each of loadedPlugins.splice(0)) each.unload();
  vi.unstubAllGlobals();
});

describe("New notebook explorer bar integration", () => {
  it("refreshes on layout ready, layout changes and settings saves, and cleans up on unload", async () => {
    const { FileExplorerNotebookButton } =
      await import("../../src/view/file-explorer-notebook-button");
    const sync = vi.spyOn(FileExplorerNotebookButton.prototype, "sync");
    const destroy = vi.spyOn(FileExplorerNotebookButton.prototype, "destroy");
    try {
      await load();
      sync.mockClear();
      app.workspace.fireLayoutReady();
      expect(sync).toHaveBeenCalledWith([], false);
      sync.mockClear();
      app.workspace.trigger("layout-change");
      expect(sync).toHaveBeenCalledWith([], false);
      plugin.settings.showNewNotebookInExplorer = true;
      await plugin.saveSettings();
      expect(sync).toHaveBeenLastCalledWith([], true);
      registered.unload();
      expect(destroy).toHaveBeenCalled();
    } finally {
      sync.mockRestore();
      destroy.mockRestore();
    }
  });
});

describe("Smart Clip view-header integration", () => {
  it("adds the action to a native view header before its ellipsis", async () => {
    await load();
    const more = {};
    const button = {
      className: "",
      type: "",
      setAttribute: vi.fn(),
      addEventListener: vi.fn(),
      remove: vi.fn(),
    };
    let current: typeof button | null = null;
    const actions = {
      querySelector(selector: string) {
        if (selector === ".finenotes-x-smart-clip-action") return current;
        return { closest: () => more };
      },
      createEl: vi.fn((_tag: string, options: { cls: string }) => {
        button.className = options.cls;
        return button;
      }),
      insertBefore(node: typeof button, before: unknown) {
        current = node;
        expect(before).toBe(more);
      },
    };
    vi.stubGlobal("document", {
      querySelectorAll: () => [actions],
    });

    await plugin.setSmartClipPosition("view-header");

    expect(button.className).toContain("finenotes-x-smart-clip-action");
    expect(button.setAttribute).toHaveBeenCalledWith("aria-label", "Smart Clip");
    expect(button.addEventListener).toHaveBeenCalledWith("click", expect.any(Function));
  });
});

describe("New notebook context menu", () => {
  function menuFor(file: TFile | TFolder, source = "file-explorer-context-menu") {
    const items: Array<{ title: string; icon: string; section: string; click: () => void }> = [];
    const menu = {
      addItem(build: (item: unknown) => void) {
        const row = { title: "", icon: "", section: "", click: () => {} };
        const item = {
          setTitle(value: string) {
            row.title = value;
            return item;
          },
          setIcon(value: string) {
            row.icon = value;
            return item;
          },
          setSection(value: string) {
            row.section = value;
            return item;
          },
          onClick(value: () => void) {
            row.click = value;
            return item;
          },
        };
        build(item);
        items.push(row);
      },
    };
    app.workspace.trigger("file-menu", menu, file, source);
    return items;
  }
  it.each(["School", "/", ""])("offers the existing dialog in folder %s", async (path) => {
    await load({ newNotebookFolder: "Default" });
    const open = vi.spyOn(plugin, "openNewNotebookDialog").mockImplementation(() => {});
    const items = menuFor(new TFolder(path));
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      title: "New notebook",
      icon: "notebook-pen",
      section: "action-primary",
    });
    items[0].click();
    expect(open).toHaveBeenCalledWith(path === "/" ? "" : path);
  });
  it.each(["School", "/", ""])(
    "offers Import notebook right below it, into folder %s",
    async (path) => {
      await load();
      const importNotebook = vi.spyOn(plugin, "openImportNotebook").mockImplementation(() => {});
      const items = menuFor(new TFolder(path));
      expect(items[1]).toMatchObject({
        title: "Import notebook (beta)…",
        icon: "finenotes-x-notebook-import",
        section: "action-primary",
      });
      items[1].click();
      expect(importNotebook).toHaveBeenCalledWith(path === "/" ? "" : path);
    },
  );
  it("uses the selected file's parent folder", async () => {
    await load();
    const open = vi.spyOn(plugin, "openNewNotebookDialog").mockImplementation(() => {});
    const file = new TFile("School/Lecture.md");
    file.parent = new TFolder("School");
    menuFor(file)[0].click();
    expect(open).toHaveBeenCalledWith("School");
  });
  it("honours an opt-out immediately and keeps other file menus unchanged", async () => {
    await load({ showNewNotebookInContextMenu: false });
    const folder = new TFolder("School");
    expect(menuFor(folder)).toHaveLength(0);
    plugin.settings.showNewNotebookInContextMenu = true;
    expect(menuFor(folder)).toHaveLength(2);
    expect(menuFor(folder, "link-context-menu")).toHaveLength(0);
    expect(menuFor(folder, "file-explorer")).toHaveLength(0);
    plugin.settings.showNewNotebookInContextMenu = false;
    expect(menuFor(folder)).toHaveLength(0);
  });
});

// --- What onload registers ----------------------------------------------------------

describe("registration", () => {
  it("keeps PDF choices out of the image menu while retaining photo scanning", async () => {
    await load();
    const { imageMenuEntries } = await import("../../src/view/image-menu");
    const entries = imageMenuEntries();
    expect(entries.map((entry) => entry.id)).toContain("scan");
    expect(entries.some((entry) => /pdf/i.test(entry.id + entry.label))).toBe(false);
  });
  it("keeps every command id users may have bound a hotkey to", async () => {
    await load();
    expect(registered.commands.map((c) => c.id).sort()).toEqual(
      [
        "audio/transcribe-cloud",
        "audio/transcribe-device",
        "cloud-ai/generate-image",
        "convert-to-notebook",
        "copy-bundled-plugin-diagnostics",
        "copy-highlighted-text",
        "copy-page-link",
        "copy-shape-diagnostics",
        "create-handwriting-note",
        "create-notebook-from-pdf",
        "create-notebook-with-last-settings",
        "export-pdf",
        "fit-reset-view",
        "import-pdf",
        "import-vault-pdf",
        "learn-handwriting",
        "new-from-template",
        "read-handwriting-on-device",
        "recognize-handwriting",
        "scan-document",
        "save-as-template",
        "save-page-as-template",
        "save-pending-notebook-recoveries",
        "share-template",
        "search-notebook",
        "show-keyboard-shortcuts",
        "show-welcome",
        "template-gallery",
        "toggle-canvas-markdown-view",
        "toggle-input-debug-overlay",
        "toggle-text-layer",
        "view-changelog",
        "write-handwriting-practice",
        "write-handwriting-symbol-practice",
        "zoom-in",
        "zoom-out",
      ].sort(),
    );
    for (const c of registered.commands) expect(c.name.trim()).not.toBe("");
  });

  // Characterization before commands move behind the plugin SDK: the palette
  // shows these names, and users search for them.
  it("keeps every command's palette name", async () => {
    await load();
    expect(Object.fromEntries(registered.commands.map((c) => [c.id, c.name]))).toEqual({
      "audio/transcribe-cloud": "Transcribe a recording",
      "audio/transcribe-device": "Transcribe a recording on this device",
      "cloud-ai/generate-image": "Generate an image with AI",
      "create-handwriting-note": "New notebook or page…",
      "create-notebook-with-last-settings": "Create notebook with last settings",
      "show-welcome": "Show the welcome",
      "create-notebook-from-pdf": "New notebook from a PDF in the vault…",
      "convert-to-notebook": "Convert single page to notebook",
      "scan-document": "Scan document into this notebook",
      "import-pdf": "Import PDF…",
      "import-vault-pdf": "Import PDF from vault…",
      "search-notebook": "Search this notebook…",
      "copy-page-link": "Copy link to current page",
      "copy-highlighted-text": "Copy highlighted text on this page",
      "export-pdf": "Export as PDF…",
      "save-as-template": "Save notebook as template…",
      "save-page-as-template": "Save page as template",
      "save-pending-notebook-recoveries": "Save pending notebook recovery copies",
      "new-from-template": "New notebook from template…",
      "template-gallery": "Browse template gallery…",
      "share-template": "Share a template with the community…",
      "toggle-canvas-markdown-view": "Switch between notebook and Markdown view",
      "toggle-text-layer": "Show or hide the text layer",
      "recognize-handwriting": "Transcribe this notebook's handwriting",
      "write-handwriting-practice": "Write a handwriting practice set",
      "write-handwriting-symbol-practice": "Write a handwriting symbol sheet",
      "learn-handwriting": "Learn my handwriting from the practice files",
      "show-keyboard-shortcuts": "Show keyboard shortcuts",
      "read-handwriting-on-device": "Show this page read on this device",
      "fit-reset-view": "Fit the page and go to the top",
      "zoom-in": "Zoom in",
      "zoom-out": "Zoom out",
      "toggle-input-debug-overlay": "Show or hide the input debug overlay",
      "copy-shape-diagnostics": "Copy shape diagnostics",
      "copy-bundled-plugin-diagnostics": "Copy bundled plugin diagnostics",
      "view-changelog": "Show the changelog",
    });
  });

  it("offers the changelog anywhere, but keyboard shortcuts only in a notebook", async () => {
    await load();
    expect(offered("view-changelog")).toBe(true);
    expect(offered("show-keyboard-shortcuts")).toBe(false);
    const toggleShortcuts = vi.fn();
    app.workspace.active = inkView({ toggleShortcuts });
    expect(offered("show-keyboard-shortcuts")).toBe(true);
    run("show-keyboard-shortcuts");
    expect(toggleShortcuts).toHaveBeenCalledTimes(1);
  });

  it("removes its image menu rows when the plugin unloads", async () => {
    await load();
    const { imageMenuEntries } = await import("../../src/view/image-menu");
    expect(imageMenuEntries().map((entry) => entry.id)).toContain("scan");
    loadedPlugins.splice(loadedPlugins.indexOf(registered), 1);
    registered.unload();
    expect(imageMenuEntries().map((entry) => entry.id)).not.toContain("scan");
  });

  it("registers the notebook view, ribbon and Smart Clip status buttons", async () => {
    await load();
    expect([...registered.views.keys()]).toEqual([INK]);
    expect(registered.ribbon.map((r) => r.icon)).toEqual(["notebook-pen"]);
    expect(registered.ribbon[0].title).toBe("New notebook");
    expect(registered.statusBar).toHaveLength(1);
    expect(registered.statusBar[0].hidden).toBe(true);
    // The import icon is FineNotes' own, so it must be registered before use.
    expect(addedIcons.has("finenotes-x-notebook-import")).toBe(true);
    expect([...registered.protocolHandlers.keys()].sort()).toEqual([
      "finenotes-x-openrouter",
      "finenotes-x-pencil",
    ]);
  });

  it("opens the import dialog on the folder it was asked for", async () => {
    await load();
    hooks.imports.length = 0;
    plugin.openImportNotebook("School");
    expect(hooks.imports).toHaveLength(1);
    expect(hooks.imports[0].folder).toBe("School");
    expect(typeof hooks.imports[0].ownFolder).toBe("boolean");
  });

  it("makes the welcome notebook from the welcome's tour, once, and reopens it after", async () => {
    await load();
    app.workspace.leaves.length = 0;
    await plugin.openWelcomeTour();
    const created = (app.vault as unknown as { created: { path: string; content: string }[] })
      .created;
    expect(created.map((c) => c.path)).toEqual(["Welcome to FolioWorks.notebook.md"]);
    expect(created[0].content).toContain("# Welcome to FolioWorks");
    expect(viewStateCalls.at(-1)?.state).toMatchObject({
      type: INK,
      state: { file: "Welcome to FolioWorks.notebook.md" },
    });
    // Already in the vault: opened again, not made again.
    await plugin.openWelcomeTour();
    expect(created).toHaveLength(1);
    expect(viewStateCalls.at(-1)?.state).toMatchObject({
      state: { file: "Welcome to FolioWorks.notebook.md" },
    });
  });

  it("makes no notebook by itself, on a first install or an update", async () => {
    for (const stored of [null, { lastSeenVersion: "0.1.0" }]) {
      await load(stored);
      app.workspace.fireLayoutReady();
      await flush();
      const created = (app.vault as unknown as { created: unknown[] }).created;
      expect(created).toEqual([]);
    }
  });

  it("reopens an existing FineNotesX tour after upgrading to FolioWorks", async () => {
    await load();
    const path = "Tours/Welcome to FineNotesX.notebook.md";
    app.addFile(path);

    await plugin.openWelcomeTour();

    expect(viewStateCalls.at(-1)?.state).toMatchObject({ type: INK, state: { file: path } });
    expect((app.vault as unknown as { created: unknown[] }).created).toEqual([]);
  });

  it("builds an InkView for a leaf", async () => {
    await load();
    const factory = registered.views.get(INK) as (leaf: WorkspaceLeaf) => unknown;
    expect(factory(new WorkspaceLeaf(app))).toBeInstanceOf(InkView);
  });
});

// --- Commands that act on the open notebook -------------------------------------------

describe("bundled plugin diagnostics command", () => {
  it("copies the current catalogue without an open notebook", async () => {
    await load();
    const writeText = vi.fn<(value: string) => Promise<void>>().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    expect(offered("copy-bundled-plugin-diagnostics")).toBe(true);
    expect(writeText).not.toHaveBeenCalled();
    run("copy-bundled-plugin-diagnostics");

    await vi.waitFor(() =>
      expect(notices.at(-1)?.message).toBe("Bundled plugin diagnostics copied."),
    );
    const report = writeText.mock.calls[0][0];
    expect(JSON.parse(report)).toMatchObject({
      fineNotesVersion: VERSION,
      sdkVersion: "0.2.2",
      liveResourceCount: expect.any(Number),
      plugins: expect.arrayContaining([expect.objectContaining({ id: "pen", state: "active" })]),
    });
    expect(app.vault.created).toHaveLength(0);
  });

  it("reports clipboard failure and becomes unavailable when the host stops", async () => {
    await load();
    const writeText = vi.fn().mockRejectedValue(new Error("Clipboard denied"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    run("copy-bundled-plugin-diagnostics");
    await vi.waitFor(() =>
      expect(notices.at(-1)?.message).toBe("Could not copy bundled plugin diagnostics."),
    );

    registered.unload();
    expect(offered("copy-bundled-plugin-diagnostics")).toBe(false);
    run("copy-bundled-plugin-diagnostics");
    expect(writeText).toHaveBeenCalledOnce();
  });
});

describe("notebook commands", () => {
  const simple: [string, string][] = [
    ["export-pdf", "exportPdf"],
    ["toggle-text-layer", "toggleTextPanel"],
    ["fit-reset-view", "resetView"],
    ["zoom-in", "zoomIn"],
    ["zoom-out", "zoomOut"],
  ];

  it.each(simple)("%s is offered only in a notebook, and calls %s", async (id, method) => {
    await load();
    expect(offered(id)).toBe(false);
    app.workspace.active = new MarkdownView();
    expect(offered(id)).toBe(false);
    const spy = vi.fn(() => Promise.resolve());
    app.workspace.active = inkView({ [method]: spy });
    expect(offered(id)).toBe(true);
    expect(spy).not.toHaveBeenCalled();
    run(id);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  describe("Copy shape diagnostics", () => {
    const report = '{"fixture":"shape diagnostics"}';
    const pathFor = (byte: string) => `FolioWorks shape diagnostics ${byte.repeat(16)}.md`;

    function candidateNames(...bytes: number[]): void {
      vi.stubGlobal("crypto", {
        getRandomValues: (array: Uint8Array) => {
          const next = bytes.shift();
          if (next === undefined) throw new Error("Unexpected extra filename attempt");
          return array.fill(next);
        },
      });
    }

    beforeEach(async () => {
      await load();
      app.workspace.active = inkView({ exportDiagnostics: () => report });
    });

    it("preserves the original note and retries indexed and vault-reported collisions", async () => {
      candidateNames(1, 2, 3);
      const existing = new Map([
        ["FolioWorks shape diagnostics.md", "Unrelated note\r\nwith existing content ✓"],
        [pathFor("01"), "Indexed collision"],
        [pathFor("02"), "Not indexed yet"],
      ]);
      app.addFile("FolioWorks shape diagnostics.md");
      app.addFile(pathFor("01"));
      const create = vi.fn(async (path: string, body: string) => {
        if (existing.has(path)) throw new Error("File already exists.");
        existing.set(path, body);
        return new TFile(path);
      });
      const modify = vi.fn((file: TFile, body: string) => existing.set(file.path, body));
      Object.assign(app.vault, { create, modify });
      const writeText = vi.fn().mockResolvedValue(undefined);
      vi.stubGlobal("navigator", { clipboard: { writeText } });

      run("copy-shape-diagnostics");

      await vi.waitFor(() =>
        expect(notices.at(-1)?.message).toContain(`copied, and saved to "${pathFor("03")}"`),
      );
      expect(create.mock.calls.map(([path]) => path)).toEqual([pathFor("02"), pathFor("03")]);
      expect(modify).not.toHaveBeenCalled();
      expect([...existing.values()]).toEqual([
        "Unrelated note\r\nwith existing content ✓",
        "Indexed collision",
        "Not indexed yet",
        expect.stringContaining(report),
      ]);
      expect(writeText).toHaveBeenCalledWith(report);
    });

    it("reserves distinct filenames while concurrent vault writes are pending", async () => {
      candidateNames(1, 1, 2);
      const create = vi.fn(app.vault.create.bind(app.vault));
      let releaseWrites!: () => void;
      const pending = new Promise<void>((resolve) => (releaseWrites = resolve));
      Object.assign(app.vault, {
        create: async (path: string, content: string) => {
          await pending;
          return create(path, content);
        },
      });
      vi.stubGlobal("navigator", {});

      run("copy-shape-diagnostics");
      run("copy-shape-diagnostics");
      expect(app.vault.created).toHaveLength(0);
      releaseWrites();

      await vi.waitFor(() => expect(notices).toHaveLength(2));
      expect(create.mock.calls.map(([path]) => path)).toEqual([pathFor("01"), pathFor("02")]);
      expect(notices.map(({ message }) => message)).toEqual([
        `Shape diagnostics saved to "${pathFor("01")}".`,
        `Shape diagnostics saved to "${pathFor("02")}".`,
      ]);
    });

    it("reports write failures and can retry the same unused candidate", async () => {
      candidateNames(1, 1);
      const create = vi.fn(app.vault.create.bind(app.vault));
      create.mockRejectedValueOnce(new Error("Disk full"));
      Object.assign(app.vault, { create });
      vi.stubGlobal("navigator", {});

      run("copy-shape-diagnostics");

      await vi.waitFor(() => expect(notices.at(-1)?.message).toMatch(/^Could not save/));
      expect(create).toHaveBeenCalledTimes(1);
      expect(app.vault.created).toHaveLength(0);
      run("copy-shape-diagnostics");
      await vi.waitFor(() =>
        expect(notices.at(-1)?.message).toBe(`Shape diagnostics saved to "${pathFor("01")}".`),
      );
      expect(app.vault.created).toHaveLength(1);
    });

    it("reports bounded collision exhaustion without writing to the occupied path", async () => {
      candidateNames(1, 1, 1, 1, 1);
      app.addFile(pathFor("01"));
      run("copy-shape-diagnostics");

      await vi.waitFor(() => expect(notices.at(-1)?.message).toMatch(/^Could not save/));
      expect(app.vault.created).toHaveLength(0);
    });
  });

  it("keeps the scan command and opens a plugin-owned scanner for the active notebook", async () => {
    await load();
    expect(offered("scan-document")).toBe(false);
    const open = vi.fn(() => ({ dispose() {} }));
    const view = inkView({ pluginPickersReady: () => true, openPluginScanner: open });
    view.pluginView = plugin.openPluginView(view);
    app.workspace.active = view;
    expect(offered("scan-document")).toBe(true);
    run("scan-document");
    expect(open).toHaveBeenCalledWith(expect.any(Function), expect.any(Function));
  });

  it("keeps the search command and opens the plugin search for the active notebook", async () => {
    await load();
    expect(offered("search-notebook")).toBe(false);
    const open = vi.fn(() => ({ dispose() {} }));
    const view = inkView({
      searchRevision: () => 0,
      notebookTextIndex: async () => [],
      openSearchDialog: open,
    });
    view.pluginView = plugin.openPluginView(view);
    app.workspace.active = view;
    expect(offered("search-notebook")).toBe(true);
    run("search-notebook");
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
  });

  it("keeps the on-device reading command scoped to enabled notebook views", async () => {
    await load();
    expect(offered("read-handwriting-on-device")).toBe(false);
    const view = inkView({ currentPageInk: () => null, searchRevision: () => 0 });
    view.pluginView = plugin.openPluginView(view);
    app.workspace.active = view;
    expect(offered("read-handwriting-on-device")).toBe(true);
    plugin.settings.handwritingOnDevice = false;
    expect(offered("read-handwriting-on-device")).toBe(false);
  });

  it("keeps the page-link command and invokes the plugin for the active notebook", async () => {
    await load();
    expect(offered("copy-page-link")).toBe(false);
    app.workspace.active = new MarkdownView();
    expect(offered("copy-page-link")).toBe(false);
    const copy = vi.fn(() => null);
    const view = inkView({
      currentPluginPage: () => ({
        id: "page-1",
        bookmarked: false,
        canBookmark: true,
        index: 0,
        count: 2,
        canReorder: true,
        canDuplicate: true,
        tabbed: false,
        canTab: true,
      }),
      copyPluginPageLink: copy,
    });
    view.pluginView = plugin.openPluginView(view);
    app.workspace.active = view;
    expect(offered("copy-page-link")).toBe(true);
    run("copy-page-link");
    expect(copy).toHaveBeenCalledWith(view.pluginView, expect.any(Number), "page-1");
  });

  it("convert-to-notebook is offered only on a single page", async () => {
    await load();
    const convert = vi.fn();
    app.workspace.active = inkView({ isSinglePage: false, convertToNotebook: convert });
    expect(offered("convert-to-notebook")).toBe(false);
    app.workspace.active = inkView({ isSinglePage: true, convertToNotebook: convert });
    expect(offered("convert-to-notebook")).toBe(true);
    expect(convert).not.toHaveBeenCalled();
    run("convert-to-notebook");
    expect(convert).toHaveBeenCalledTimes(1);
  });

  it("recognize-handwriting runs the selected provider on the notebook", async () => {
    await load();
    const prepareTranscription = vi.fn(() => null);
    const view = inkView({ prepareTranscription });
    view.pluginView = plugin.openPluginView(view);
    app.workspace.active = view;
    expect(offered("recognize-handwriting")).toBe(true);
    run("recognize-handwriting");
    await flush();
    expect(prepareTranscription).toHaveBeenCalledTimes(1);
    const [provider, auto] = prepareTranscription.mock.calls[0] as unknown as [
      { id: string },
      boolean,
    ];
    expect(provider.id).toBe("manual");
    expect(auto).toBe(false);
  });

  // The command moved into the bundled changelog plugin (M3), which shows the
  // notes in a host dialog with the same title instead of WhatsNewModal.
  it("view-changelog opens every released section", async () => {
    await load();
    run("view-changelog");
    await Promise.resolve();
    expect(hooks.dialogs).toHaveLength(1);
    expect(hooks.dialogs[0]!.title).toBe("What's new in FolioWorks");
    const shown = hooks.dialogs[0]!.markdown;
    expect(shown).toContain("Nine.");
    expect(shown).toContain("Eight.");
    expect(shown).not.toContain("Not out yet.");
  });
});

describe("remembering the main pen", () => {
  it("does not save a selected favorite as the main pen", () => {
    const saveLastPen = vi.fn();
    const favoriteSelected = vi.fn(() => true);
    const view = inkView({
      plugin: { saveLastPen },
      toolbar: { isFavoritePenSelected: favoriteSelected },
      toolState: { tool: "pen", penType: "ball", color: "#e03131", size: 2 },
    }) as unknown as { rememberPen(): void };

    view.rememberPen();
    expect(saveLastPen).not.toHaveBeenCalled();
    favoriteSelected.mockReturnValue(false);
    view.rememberPen();
    expect(saveLastPen).toHaveBeenCalledWith({ type: "ball", color: "#e03131", size: 2 });
  });
});

// --- Which view a file opens in -------------------------------------------------------

describe("view routing on open", () => {
  it.each([
    ["Physics.notebook.md"],
    ["Sketch.page.md"],
    ["Old.ink.md"],
    ["Loud.NOTEBOOK.md"],
    ["Folder/Deep/Physics.notebook.md"],
  ])("opens %s in the notebook view", async (path) => {
    await load();
    app.addFile(path);
    const leaf = new WorkspaceLeaf(app);
    const asked = { type: "markdown", state: { file: path, mode: "source" }, active: true };
    const eState = { focus: true };
    await leaf.setViewState(asked, eState);
    expect(viewStateCalls).toHaveLength(1);
    expect(viewStateCalls[0].state).toEqual({ ...asked, type: INK });
    expect(viewStateCalls[0].eState).toBe(eState);
    // The caller's object is left alone.
    expect(asked.type).toBe("markdown");
  });

  it.each([
    [{ goodobsidian: true }, INK],
    [{ inkedmark: true }, INK],
    [{ goodobsidian: "true" }, "markdown"],
    [{ goodobsidian: false }, "markdown"],
    [{ inkedmark: 1 }, "markdown"],
    [{ tags: ["x"] }, "markdown"],
  ])("a plain .md file with frontmatter %j opens as %s", async (fm, type) => {
    await load();
    app.addFile("Note.md", fm);
    await new WorkspaceLeaf(app).setViewState({ type: "markdown", state: { file: "Note.md" } });
    expect(viewStateCalls[0].state.type).toBe(type);
  });

  it("leaves other files, other types and odd states alone", async () => {
    await load();
    app.addFile("Plain.md");
    app.addFile("Drawing.notebook.canvas");
    app.addFile("Physics.notebook.md");
    const states = [
      { type: "markdown", state: { file: "Plain.md" } },
      { type: "markdown", state: { file: "Drawing.notebook.canvas" } },
      { type: "markdown", state: { file: "Missing.notebook.md" } },
      { type: "markdown", state: {} },
      { type: "markdown" },
      { type: "markdown", state: { file: 7 } },
      { type: "pdf", state: { file: "Physics.notebook.md" } },
      { type: INK, state: { file: "Physics.notebook.md" } },
      { type: "empty", state: {} },
    ];
    for (const state of states) await new WorkspaceLeaf(app).setViewState(state);
    expect(viewStateCalls.map((c) => c.state)).toEqual(states);
  });

  it("puts the original setViewState back on unload", async () => {
    const original = WorkspaceLeaf.prototype.setViewState.bind(WorkspaceLeaf.prototype);
    const before = Object.getOwnPropertyDescriptor(WorkspaceLeaf.prototype, "setViewState");
    await load();
    expect(Object.getOwnPropertyDescriptor(WorkspaceLeaf.prototype, "setViewState")).not.toEqual(
      before,
    );
    registered.unload();
    expect(Object.getOwnPropertyDescriptor(WorkspaceLeaf.prototype, "setViewState")).toEqual(
      before,
    );
    app.addFile("Physics.notebook.md");
    await new WorkspaceLeaf(app).setViewState({
      type: "markdown",
      state: { file: "Physics.notebook.md" },
    });
    expect(viewStateCalls[0].state.type).toBe("markdown");
    expect(typeof original).toBe("function");
  });
});

describe("view routing of open leaves", () => {
  it("switches markdown leaves that show ink files when the layout changes", async () => {
    await load();
    const ink = app.addFile("Physics.notebook.md");
    const flagged = app.addFile("Flagged.md", { goodobsidian: true });
    const plain = app.addFile("Plain.md");
    const inkLeafA = markdownLeaf(ink, { active: true, pinned: true });
    const flaggedLeaf = markdownLeaf(flagged);
    markdownLeaf(plain);
    markdownLeaf(null);
    const other = new WorkspaceLeaf(app);
    other.view = {};
    other.state = { type: "markdown", state: { file: ink.path } };
    app.workspace.leaves.push(other);

    app.workspace.trigger("layout-change");
    await flush();

    expect(viewStateCalls.map((c) => c.leaf)).toEqual([inkLeafA, flaggedLeaf]);
    expect(viewStateCalls[0].state).toEqual({
      type: INK,
      state: { file: ink.path, mode: "source" },
      active: true,
      pinned: true,
    });
    expect(viewStateCalls[1].state).toEqual({
      type: INK,
      state: { file: flagged.path, mode: "source" },
    });
  });

  it("does the same once the layout is ready", async () => {
    // An existing install: a first one would also greet the user.
    await load({ lastSeenVersion: VERSION });
    const leaf = markdownLeaf(app.addFile("Physics.notebook.md"));
    app.workspace.fireLayoutReady();
    await flush();
    expect(viewStateCalls.map((c) => c.leaf)).toEqual([leaf]);
    expect(viewStateCalls[0].state.type).toBe(INK);
  });
});

describe("toggling between the notebook and markdown", () => {
  it("is offered for a notebook, and for markdown showing an ink file", async () => {
    await load();
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    const file = app.addFile("Physics.notebook.md");
    app.workspace.active = inkView({ file });
    expect(offered("toggle-canvas-markdown-view")).toBe(true);
    app.workspace.active = inkView({ file: null });
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    const md = new MarkdownView();
    md.file = file;
    app.workspace.active = md;
    expect(offered("toggle-canvas-markdown-view")).toBe(true);
    md.file = app.addFile("Plain.md");
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    md.file = null;
    expect(offered("toggle-canvas-markdown-view")).toBe(false);
    expect(viewStateCalls).toHaveLength(0);
  });

  it("goes to markdown, stays there, and comes back", async () => {
    await load();
    const file = app.addFile("Physics.notebook.md");
    const leaf = inkLeaf(file);
    leaf.state = { type: INK, state: { file: file.path, scroll: 3 }, active: true };
    app.workspace.active = leaf.view;

    run("toggle-canvas-markdown-view");
    await flush();
    expect(viewStateCalls).toHaveLength(1);
    expect(viewStateCalls[0].leaf).toBe(leaf);
    expect(viewStateCalls[0].state).toEqual({
      type: "markdown",
      state: { file: file.path, scroll: 3, mode: "source" },
      active: true,
    });

    // The layout change that follows does not flip it straight back...
    const md = new MarkdownView(leaf);
    md.file = file;
    leaf.view = md;
    app.workspace.trigger("layout-change");
    await flush();
    expect(viewStateCalls).toHaveLength(1);
    // ...nor does opening the same file elsewhere.
    await new WorkspaceLeaf(app).setViewState({ type: "markdown", state: { file: file.path } });
    expect(viewStateCalls[1].state.type).toBe("markdown");

    // And back.
    app.workspace.active = md;
    run("toggle-canvas-markdown-view");
    await flush();
    expect(viewStateCalls[2].leaf).toBe(leaf);
    expect(viewStateCalls[2].state).toEqual({
      type: INK,
      state: { file: file.path, scroll: 3, mode: "source" },
      active: true,
    });
    // From now on the file opens as a notebook again.
    await new WorkspaceLeaf(app).setViewState({ type: "markdown", state: { file: file.path } });
    expect(viewStateCalls[3].state.type).toBe(INK);
  });
});

// --- Settings --------------------------------------------------------------------------

describe("loading settings", () => {
  it("starts from the defaults when nothing is saved", async () => {
    await load(null);
    expect(plugin.settings).toEqual(DEFAULT_SETTINGS);
    expect(plugin.settings).not.toBe(DEFAULT_SETTINGS);
    plugin.settings.apiKeys.openai = "x";
    expect(DEFAULT_SETTINGS.apiKeys).toEqual({});
  });

  it("lays saved values over the defaults, one level deep", async () => {
    await load({ defaultSize: 8, lassoFilter: { ink: false }, futureSetting: 42 });
    expect(plugin.settings.defaultSize).toBe(8);
    expect(plugin.settings.pressureWidth).toBe(DEFAULT_SETTINGS.pressureWidth);
    expect(plugin.settings.lassoFilter).toEqual({ ink: false });
    expect((plugin.settings as unknown as Record<string, unknown>).futureSetting).toBe(42);
  });

  it("keeps rapid settings writes in order", async () => {
    await load();
    const pending: Array<{ value: number; resolve: () => void }> = [];
    (plugin as unknown as { saveData: (data: unknown) => Promise<void> }).saveData = (data) =>
      new Promise<void>((resolve) => {
        const settings = data as { defaultSize: number };
        pending.push({ value: settings.defaultSize, resolve });
      });

    plugin.settings.defaultSize = 4;
    const first = plugin.saveSettings();
    await Promise.resolve();
    plugin.settings.defaultSize = 9;
    const second = plugin.saveSettings();
    await Promise.resolve();

    expect(pending.map((write) => write.value)).toEqual([9]);
    pending[0].resolve();
    await first;
    await Promise.resolve();
    expect(pending.map((write) => write.value)).toEqual([9, 9]);
    pending[1].resolve();
    await second;
  });

  it("allows a later settings save after one write fails", async () => {
    await load();
    let attempts = 0;
    (plugin as unknown as { saveData: () => Promise<void> }).saveData = () => {
      attempts++;
      return attempts === 1 ? Promise.reject(new Error("Disk busy")) : Promise.resolve();
    };

    await expect(plugin.saveSettings()).rejects.toThrow("Disk busy");
    await expect(plugin.saveSettings()).resolves.toBeUndefined();
    expect(attempts).toBe(2);
  });

  it("keeps a saved key record, and replaces one that is not a record", async () => {
    await load({ apiKeys: { openai: "sk-1" } }, VERSION, false);
    expect(plugin.settings.apiKeys).toEqual({ openai: "sk-1" });
    expect(plugin.keys.secure).toBe(false);
    expect(plugin.keys.get("openai")).toBe("sk-1");
    registered.unload();
    await load({ apiKeys: "sk-1" }, VERSION, false);
    expect(plugin.settings.apiKeys).toEqual({});
    registered.unload();
    await load({ apiKeys: null }, VERSION, false);
    expect(plugin.settings.apiKeys).toEqual({});
  });

  it("says which page took the app down while it was read on the device, and skips it", async () => {
    const mark = { path: "School/Maths.notebook.md", key: "p3", hash: "h3", page: 3 };
    const reading = JSON.stringify({ version: VERSION, reading: mark, crashed: [] });
    await load({ lastSeenVersion: VERSION }, VERSION, true, {
      "finenotes-x:device-reading": reading,
    });
    expect(plugin.readingGuard.paused).toBe(true);
    expect(plugin.readingGuard.skipped(mark.path)).toEqual(new Map([["p3", "h3"]]));
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toMatch(/page 3 of "Maths\.notebook\.md"/);
  });

  it("starts quietly after a run whose readings all finished", async () => {
    await load({ lastSeenVersion: VERSION });
    expect(plugin.readingGuard.paused).toBe(false);
    expect(notices).toHaveLength(0);
  });

  it("moves plain-text keys into the keychain, and says so", async () => {
    await load({ apiKeys: { openai: "sk-1" }, lastSeenVersion: VERSION });
    expect(plugin.keys.secure).toBe(true);
    expect(plugin.keys.get("openai")).toBe("sk-1");
    expect(plugin.settings.apiKeys).toEqual({});
    expect(registered.saved.at(-1)?.apiKeys).toEqual({});
    expect(notices).toHaveLength(1);
    expect(notices[0].message).toMatch(/keychain/i);
  });

  it("keeps an unassigned pre-0.5 key working for the selected cloud vendor only", async () => {
    await load({ llmApiKey: "  legacy  ", llmVendor: "anthropic", lastSeenVersion: VERSION });
    // Whether it moved or stayed, the selected vendor reads it and no other does.
    expect(plugin.apiKeyFor("anthropic")).toBe("legacy");
    expect(plugin.apiKeyFor("custom")).toBe("");
  });

  it("lands a removed recognition provider on Manual and drops its settings", async () => {
    await load({
      recognitionProviderId: "trocr-local",
      experimentalTrocr: true,
      trocrModel: "base",
      lastSeenVersion: VERSION,
    });
    expect(plugin.settings.recognitionProviderId).toBe("manual");
    const loaded = plugin.settings as unknown as Record<string, unknown>;
    expect("experimentalTrocr" in loaded).toBe(false);
    expect("trocrModel" in loaded).toBe(false);
    await plugin.saveSettings();
    expect(registered.saved.at(-1)).not.toHaveProperty("trocrModel");
  });

  it("drops the old pressure setting: pressure is the advanced pressureWidth now, off (2026-09-30)", async () => {
    await load({ pressureEnabled: true, lastSeenVersion: VERSION });
    const loaded = plugin.settings as unknown as Record<string, unknown>;
    expect("pressureEnabled" in loaded).toBe(false);
    expect(plugin.settings.pressureWidth).toBe(false);
    await plugin.saveSettings();
    expect(registered.saved.at(-1)).not.toHaveProperty("pressureEnabled");
  });

  it("carries the old crosshair toggle over to the cursor choice (FineNotes#27)", async () => {
    await load({ penCursor: true, lastSeenVersion: VERSION });
    expect(plugin.settings.penCursor).toBe("ink");
    await load({ penCursor: false, lastSeenVersion: VERSION });
    expect(plugin.settings.penCursor).toBe("arrow");
    await load({ penCursor: "crosshair", lastSeenVersion: VERSION });
    expect(plugin.settings.penCursor).toBe("crosshair");
    await plugin.saveSettings();
    expect(registered.saved.at(-1)?.penCursor).toBe("crosshair");
  });

  it("keeps the cloud AI provider", async () => {
    await load({ recognitionProviderId: "llm-byok" });
    expect(plugin.settings.recognitionProviderId).toBe("llm-byok");
    expect(plugin.activeProvider().id).toBe("llm-byok");
  });
});

describe("settings after a change of plugin id", () => {
  const OLD_FILE = ".obsidian/plugins/finenotes/data.json";
  let reads: string[];

  /** Load under `id`, with `oldFile` as the old folder's data.json (null: none). */
  async function loadAs(id: string, oldFile: string | null, own: unknown = null): Promise<void> {
    reads = [];
    app = fakeApp();
    Object.assign(app.vault as object, {
      configDir: ".obsidian",
      adapter: {
        exists: (path: string) => Promise.resolve(path === OLD_FILE && oldFile !== null),
        read: (path: string) => {
          reads.push(path);
          return oldFile === null ? Promise.reject(new Error("missing")) : Promise.resolve(oldFile);
        },
      },
    });
    plugin = new GoodObsidianPlugin(
      app as never,
      { id, name: "Renamed", version: VERSION } as never,
    );
    registered = plugin as unknown as Registered;
    loadedPlugins.push(registered);
    registered.stored = own;
    await plugin.onload();
  }

  it("carries the old id's settings over once, into the new folder", async () => {
    await loadAs("inkbook", JSON.stringify({ defaultSize: 8, lastSeenVersion: VERSION }));
    expect(plugin.settings.defaultSize).toBe(8);
    expect(registered.saved[0]).toMatchObject({ defaultSize: 8 });
    expect(reads).toEqual([OLD_FILE]);
  });

  it("prefers the new folder's own settings", async () => {
    await loadAs("inkbook", JSON.stringify({ defaultSize: 8 }), { defaultSize: 5 });
    expect(plugin.settings.defaultSize).toBe(5);
    expect(reads).toEqual([]);
  });

  it("never looks for itself under the old id", async () => {
    await loadAs("finenotes", JSON.stringify({ defaultSize: 8 }));
    expect(plugin.settings.defaultSize).toBe(DEFAULT_SETTINGS.defaultSize);
    expect(reads).toEqual([]);
  });

  it.each([["not json"], ["[1, 2]"], ["null"]])("starts from the defaults on %j", async (text) => {
    await loadAs("inkbook", text);
    expect(plugin.settings.defaultSize).toBe(DEFAULT_SETTINGS.defaultSize);
  });

  it("starts from the defaults when there is no old folder", async () => {
    await loadAs("inkbook", null);
    expect(plugin.settings).toMatchObject({ defaultSize: DEFAULT_SETTINGS.defaultSize });
    expect(reads).toEqual([]);
  });
});

// --- What's new --------------------------------------------------------------------------

describe("The welcome", () => {
  it("greets a first install in a vault with no notebooks", async () => {
    await load(null);
    app.workspace.fireLayoutReady();
    await flush();
    expect(hooks.welcomes).toBe(1);
  });

  it("does not greet a vault that already has FineNotes settings", async () => {
    await load({ lastSeenVersion: VERSION });
    app.workspace.fireLayoutReady();
    await flush();
    expect(hooks.welcomes).toBe(0);
  });

  it("does not greet a vault that already holds a notebook", async () => {
    await load(null);
    app.addFile("School/Biology.notebook.md");
    app.workspace.fireLayoutReady();
    await flush();
    expect(hooks.welcomes).toBe(0);
  });

  it("can be shown again from the command", async () => {
    await load({ lastSeenVersion: VERSION });
    run("show-welcome");
    expect(hooks.welcomes).toBe(1);
  });
});

describe("What's new", () => {
  it("stays silent on a fresh install, and remembers the version", async () => {
    await load(null);
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved.at(-1)?.lastSeenVersion).toBe(VERSION);
  });

  it("shows what came since the last version seen", async () => {
    await load({ lastSeenVersion: "0.8.0" });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain("Nine.");
    expect(opened[0]).toContain("Eight point one.");
    expect(opened[0]).not.toContain("Eight.\n");
    expect(registered.saved.at(-1)?.lastSeenVersion).toBe(VERSION);
  });

  it("shows only the newest section when the last version is unknown", async () => {
    await load({ defaultSize: 3 });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toHaveLength(1);
    expect(opened[0]).toContain("Nine.");
    expect(opened[0]).not.toContain("Eight");
  });

  it("does nothing when the version is the one already seen", async () => {
    await load({ lastSeenVersion: VERSION });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved).toEqual([]);
  });

  it("records a downgrade without showing anything", async () => {
    await load({ lastSeenVersion: "1.2.0" });
    app.workspace.fireLayoutReady();
    await flush();
    expect(opened).toEqual([]);
    expect(registered.saved.at(-1)?.lastSeenVersion).toBe(VERSION);
  });
});

// --- The Scribble tip ------------------------------------------------------------------

describe("the Scribble notice", () => {
  it("shows once, on an iPad, and stays until dismissed", async () => {
    await load({ lastSeenVersion: VERSION });
    Object.assign(Platform, { isIosApp: true, isTablet: true, isMobile: true });
    await plugin.maybeShowScribbleNotice();
    expect(notices).toHaveLength(1);
    expect(notices[0].timeout).toBe(0);
    expect(notices[0].message).toMatch(/Scribble/);
    expect(plugin.settings.scribbleNoticeShown).toBe(true);
    expect(registered.saved.at(-1)?.scribbleNoticeShown).toBe(true);
    await plugin.maybeShowScribbleNotice();
    expect(notices).toHaveLength(1);
  });

  it("is not shown on an iPhone or a desktop, and not again after a sync", async () => {
    await load({ lastSeenVersion: VERSION });
    Object.assign(Platform, { isIosApp: true, isTablet: false, isPhone: true });
    await plugin.maybeShowScribbleNotice();
    Object.assign(Platform, { isIosApp: false, isTablet: true });
    await plugin.maybeShowScribbleNotice();
    expect(notices).toEqual([]);
    expect(registered.saved).toEqual([]);
    registered.unload();
    await load({ lastSeenVersion: VERSION, scribbleNoticeShown: true });
    Object.assign(Platform, { isIosApp: true, isTablet: true });
    await plugin.maybeShowScribbleNotice();
    expect(notices).toEqual([]);
  });
});

// --- Consent before recognition -----------------------------------------------------------

describe("running recognition", () => {
  it("does not send audio if the originating view changes during consent", async () => {
    await load({ lastSeenVersion: VERSION });
    let finish!: (accepted: boolean) => void;
    let live = true;
    vi.spyOn(plugin, "textAiConfig").mockReturnValue({
      vendor: "openai",
      model: "",
      apiKey: "test",
      baseUrl: "",
    });
    vi.spyOn(plugin, "confirmAiSend").mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const pending = plugin.transcribeAudioFile(
      new ArrayBuffer(1),
      "audio/mp4",
      undefined,
      () => live,
    );
    live = false;
    finish(true);
    expect(await pending).toBeNull();
  });
  function target() {
    return { recognize: vi.fn((_provider: unknown, _auto?: boolean) => Promise.resolve()) };
  }

  it("runs Manual straight away, asking nothing", async () => {
    await load({ lastSeenVersion: VERSION });
    const t = target();
    await plugin.runRecognition(t, true);
    expect(hooks.confirms).toBe(0);
    expect(t.recognize).toHaveBeenCalledWith(expect.objectContaining({ id: "manual" }), true);
  });

  it("never asks from a background run, and skips it without consent", async () => {
    await load({ lastSeenVersion: VERSION, recognitionProviderId: "llm-byok" });
    const t = target();
    await plugin.runRecognition(t, true);
    expect(hooks.confirms).toBe(0);
    expect(t.recognize).not.toHaveBeenCalled();
  });

  it("asks once before the first cloud run, and remembers a yes", async () => {
    await load({ lastSeenVersion: VERSION, recognitionProviderId: "llm-byok" });
    const t = target();
    await plugin.runRecognition(t);
    expect(hooks.confirms).toBe(1);
    expect(t.recognize).toHaveBeenCalledWith(expect.objectContaining({ id: "llm-byok" }), false);
    expect(plugin.settings.cloudConsentGiven).toBe(true);
    expect(registered.saved.at(-1)?.cloudConsentGiven).toBe(true);
    await plugin.runRecognition(t, true);
    expect(hooks.confirms).toBe(1);
    expect(t.recognize).toHaveBeenCalledTimes(2);
  });

  it("does nothing on a no", async () => {
    await load({ lastSeenVersion: VERSION, recognitionProviderId: "llm-byok" });
    hooks.confirmAnswer = false;
    const t = target();
    await plugin.runRecognition(t);
    expect(hooks.confirms).toBe(1);
    expect(t.recognize).not.toHaveBeenCalled();
    expect(plugin.settings.cloudConsentGiven).toBe(false);
  });

  it("treats the custom endpoint as a separate destination", async () => {
    await load({
      lastSeenVersion: VERSION,
      recognitionProviderId: "llm-byok",
      llmVendor: "custom",
      cloudConsentGiven: true,
    });
    const t = target();
    await plugin.runRecognition(t, true);
    expect(t.recognize).not.toHaveBeenCalled();
    await plugin.runRecognition(t);
    expect(hooks.confirms).toBe(1);
    expect(plugin.settings.customConsentGiven).toBe(true);
    expect(t.recognize).toHaveBeenCalledTimes(1);
  });
});

// --- OpenRouter's one-click connect ------------------------------------------------------

describe("OpenRouter connect", () => {
  function challengeOf(url: string): string {
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://openrouter.ai/auth");
    expect(parsed.searchParams.get("callback_url")).toBe("obsidian://finenotes-x-openrouter");
    expect(parsed.searchParams.get("code_challenge_method")).toBe("S256");
    return parsed.searchParams.get("code_challenge") ?? "";
  }

  async function connect(): Promise<string> {
    await plugin.startOpenRouterConnect();
    const url = openWindow.mock.calls.at(-1)?.[0] as string;
    return challengeOf(url);
  }

  function callback(params: Record<string, string>): Promise<void> {
    const handler = registered.protocolHandlers.get("finenotes-x-openrouter");
    if (!handler) throw new Error("no handler");
    handler(params);
    return flush();
  }

  it("reuses the same challenge until it is used or cancelled", async () => {
    await load({ lastSeenVersion: VERSION });
    const first = await connect();
    expect(first).not.toBe("");
    expect(await connect()).toBe(first);
    plugin.cancelOpenRouterConnect();
    expect(await connect()).not.toBe(first);
  });

  it("trades the code for a key, stores it and selects OpenRouter", async () => {
    await load({ lastSeenVersion: VERSION, llmVendor: "anthropic" });
    const challenge = await connect();
    hooks.post = () => Promise.resolve({ status: 200, json: { key: "sk-or-v1-abc" } });
    await callback({ action: "finenotes-x-openrouter", code: "one-time" });

    expect(hooks.posts).toHaveLength(1);
    const sent = hooks.posts[0];
    expect(sent.url).toBe("https://openrouter.ai/api/v1/auth/keys");
    const body = sent.body as Record<string, string>;
    expect(body.code).toBe("one-time");
    expect(body.code_challenge_method).toBe("S256");
    expect(await codeChallenge(body.code_verifier)).toBe(challenge);

    expect(plugin.keys.get("openrouter")).toBe("sk-or-v1-abc");
    expect(plugin.settings.llmVendor).toBe("openrouter");
    expect(registered.saved.at(-1)?.llmVendor).toBe("openrouter");
    expect(notices.at(-1)?.message).toMatch(/connected/i);

    // The verifier is spent: a replayed redirect finds nothing pending.
    await callback({ code: "one-time" });
    expect(hooks.posts).toHaveLength(1);
  });

  it("refreshes the settings tab when it is on screen", async () => {
    await load({ lastSeenVersion: VERSION });
    const tab = (plugin as unknown as { settingTabs: { containerEl: { isConnected: boolean } }[] })
      .settingTabs[0] as { containerEl: { isConnected: boolean }; refresh: () => void };
    const refresh = vi.fn();
    tab.refresh = refresh;
    await connect();
    hooks.post = () => Promise.resolve({ status: 200, json: { key: "k1" } });
    await callback({ code: "c" });
    expect(refresh).not.toHaveBeenCalled();
    tab.containerEl.isConnected = true;
    await connect();
    await callback({ code: "c" });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("gives up with a notice when there is no code or nothing pending", async () => {
    await load({ lastSeenVersion: VERSION });
    await callback({});
    expect(notices).toHaveLength(1);
    await callback({ code: "c" });
    expect(notices).toHaveLength(2);
    expect(hooks.posts).toEqual([]);
    // No code does not spend a pending verifier.
    const challenge = await connect();
    await callback({});
    expect(await connect()).toBe(challenge);
  });

  it.each([
    ["the network fails", () => Promise.reject(new Error("offline"))],
    ["the server refuses", () => Promise.resolve({ status: 401, json: {} })],
    ["no key comes back", () => Promise.resolve({ status: 200, json: { nope: 1 } })],
    ["the body is unreadable", () => Promise.resolve({ status: 200, json: null })],
  ])("stores nothing when %s", async (_what, reply) => {
    await load({ lastSeenVersion: VERSION, llmVendor: "anthropic" });
    await connect();
    hooks.post = reply as never;
    await callback({ code: "c" });
    expect(plugin.keys.get("openrouter")).toBe("");
    expect(plugin.settings.llmVendor).toBe("anthropic");
    expect(notices).toHaveLength(1);
    // The attempt spent the verifier either way.
    await callback({ code: "c" });
    expect(hooks.posts).toHaveLength(1);
  });

  it("says which status the exchange failed with", async () => {
    await load({ lastSeenVersion: VERSION });
    await connect();
    hooks.post = () => Promise.resolve({ status: 503, json: {} });
    await callback({ code: "c" });
    expect(notices[0].message).toContain("503");
  });
});

// --- The debug overlay ---------------------------------------------------------------------

describe("the input debug overlay", () => {
  it("switches every open notebook, saves, and says so from the command", async () => {
    await load({ lastSeenVersion: VERSION });
    const a = vi.fn();
    const b = vi.fn();
    inkLeaf(app.addFile("A.notebook.md"), { setDebug: a });
    inkLeaf(app.addFile("B.notebook.md"), { setDebug: b });
    markdownLeaf(app.addFile("Plain.md"));

    run("toggle-input-debug-overlay");
    await flush();
    expect(plugin.settings.debugHud).toBe(true);
    expect(registered.saved.at(-1)?.debugHud).toBe(true);
    expect(a).toHaveBeenCalledWith(true);
    expect(b).toHaveBeenCalledWith(true);
    expect(notices).toHaveLength(1);

    await plugin.setDebugHud(false);
    expect(a).toHaveBeenLastCalledWith(false);
    expect(plugin.settings.debugHud).toBe(false);
    expect(notices).toHaveLength(1);
  });
});

describe("bundled plugin management", () => {
  it("closes open import dialogs when the notebook import plugin stops", async () => {
    await load({ lastSeenVersion: VERSION });
    plugin.openImportNotebook();
    plugin.openImportNotebook();
    await plugin.setBundledPluginEnabled("notebook-import", false);
    expect(hooks.importCloses).toBe(2);
  });

  it("restores disabled features and persists enable and disable choices", async () => {
    await load({ disabledBundledPlugins: ["audio", "audio", 7] });
    expect(plugin.settings.disabledBundledPlugins).toEqual(["audio"]);
    expect(plugin.pluginHost?.status("audio")?.state).toBe("disabled");
    await plugin.setBundledPluginEnabled("audio", true);
    expect(plugin.pluginHost?.status("audio")?.state).toBe("active");
    expect(plugin.settings.disabledBundledPlugins).toEqual([]);
    await plugin.setBundledPluginEnabled("audio", false);
    expect(plugin.pluginHost?.status("audio")?.state).toBe("disabled");
    expect(registered.saved.at(-1)?.disabledBundledPlugins).toEqual(["audio"]);
    await expect(plugin.setBundledPluginEnabled("missing", true)).rejects.toThrow("Unknown");
    await plugin.setBundledPluginEnabled("reference-pen", true);
    expect(plugin.pluginHost?.status("reference-pen")?.state).toBe("active");
    expect(plugin.settings.disabledBundledPlugins).toContain("reference-ruler");
  });

  it("serializes rapid changes to the same plugin", async () => {
    await load();
    let finishSave!: () => void;
    const pendingSave = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    const save = vi.spyOn(plugin, "saveSettings").mockReturnValueOnce(pendingSave);
    const disable = plugin.setBundledPluginEnabled("audio", false);
    const enable = plugin.setBundledPluginEnabled("audio", true);
    await Promise.resolve();
    expect(plugin.settings.disabledBundledPlugins).toEqual(["audio"]);
    expect(save).toHaveBeenCalledOnce();
    finishSave();
    await Promise.all([disable, enable]);
    expect(plugin.settings.disabledBundledPlugins).toEqual([]);
    expect(plugin.pluginHost?.status("audio")?.state).toBe("active");
  });

  it("does not change a plugin if saving the preference fails", async () => {
    await load();
    vi.spyOn(plugin, "saveSettings").mockRejectedValueOnce(new Error("disk full"));
    await expect(plugin.setBundledPluginEnabled("audio", false)).rejects.toThrow("disk full");
    expect(plugin.pluginHost?.status("audio")?.state).toBe("active");
    expect(plugin.settings.disabledBundledPlugins).toBeUndefined();
    await plugin.setBundledPluginEnabled("audio", false);
    expect(plugin.pluginHost?.status("audio")?.state).toBe("disabled");
  });
});
