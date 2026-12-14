import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { renderControls } = await import("../../src/ui/plugin-dialog");
const { PluginHost } = await import("../../src/plugin-host/host");
const { CommandRegistry } = await import("../../src/plugin-host/commands");
const { ToolbarRegistry, uiProvider } = await import("../../src/plugin-host/ui");
const { CompanionPaletteRegistry } = await import("../../src/plugin-host/companion");
const { SelectionSaveRegistry, contentProvider, isSafeSvg } =
  await import("../../src/plugin-host/content");
const { preferenceProvider } = await import("../../src/plugin-host/preferences");
const { stickersPlugin } = await import("../../src/plugins/stickers");
const { stickerCollections, FAVORITE_HOLD_MS } =
  await import("../../src/plugins/stickers/sticker-picker");
const { STICKY_NOTE_COLORS, stickyNoteSvg, stickyNoteFileName } =
  await import("../../src/plugins/stickers/sticky-note-paper");
const { STICKERS, stickerFileName, stickerSvg } = await import("../../src/sdk/stickers");
const { PALETTE } = await import("../../src/constants");

import type { ToolPorts } from "../../src/plugin-host/tools";
import type { ContentPorts } from "../../src/plugin-host/content";
import type {
  ContentService,
  Control,
  LibraryListing,
  PluginContext,
  PluginDefinition,
  PreferenceService,
  ViewContext,
} from "../../src/sdk";

type Info = string | { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
class Element extends FakeEl {
  value = "";
  scrollTop = 0;
  override attrs: Record<string, string> = {};
  override createEl(tag: string, info?: Info): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [key, value] of Object.entries(info.attr)) child.setAttribute(key, value);
      child.value = info.attr.value ?? "";
    }
    this.append(child);
    return child;
  }
  override setAttribute(name: string, value: string): void {
    this.attrs[name] = value;
  }
}

const image = (path: string) => ({
  path,
  name: path
    .split("/")
    .pop()!
    .replace(/\.[^.]+$/, ""),
  preview: `app://${path}`,
});

async function setup(options: { favorites?: unknown; extra?: PluginDefinition[] } = {}) {
  const toolbar = new ToolbarRegistry();
  const companion = new CompanionPaletteRegistry();
  const selection = new SelectionSaveRegistry();
  const opened: Parameters<ToolPorts["openOptions"]>[0][] = [];
  const openOptions: ToolPorts["openOptions"] = (menu) => {
    opened.push(menu);
    return { dispose: vi.fn() };
  };
  const notice = vi.fn();
  const settings: Record<string, unknown> = {
    stickerFolder: "Stickers/",
    stickerFavorites: options.favorites ?? ["builtin:arrow-loop"],
  };
  let listing: ReturnType<ContentPorts["list"]> = {
    images: [image("Stickers/loose.png")],
    folders: [
      {
        name: "Zoo",
        path: "Stickers/Zoo",
        images: [image("Stickers/Zoo/b.png"), image("Stickers/Zoo/a.png")],
      },
      { name: "Empty", path: "Stickers/Empty", images: [] },
    ],
  };
  const ports = {
    ready: vi.fn(() => true),
    folder: () => "Stickers",
    list: vi.fn(() => listing),
    insertSvg: vi.fn(async () => true),
    insertFile: vi.fn(async () => true),
    selection,
  } satisfies ContentPorts;
  const write = vi.fn(async (key: string, value: unknown) => {
    settings[key] = value;
  });
  const report = vi.fn();
  const host = new PluginHost({
    definitions: [stickersPlugin(), ...(options.extra ?? [])],
    services: {
      ui: uiProvider({
        toolbar,
        commands: new CommandRegistry({ add: vi.fn(), remove: vi.fn() }, () => null),
        dialogs: { open: () => ({ dispose: vi.fn() }) },
        notice,
        openOptions,
        companion,
      }),
      content: contentProvider(ports),
      preferences: preferenceProvider({ read: (key) => settings[key], write }),
    },
    report,
  });
  await host.start();
  host.openView("v", "document");
  return {
    host,
    toolbar,
    companion,
    selection,
    opened,
    ports,
    settings,
    write,
    notice,
    report,
    setListing: (next: typeof listing) => {
      listing = next;
    },
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

function context() {
  const cleanups: (() => void)[] = [];
  const dispose = () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
  return {
    app: {} as never,
    owner: {} as never,
    guard: <Args extends unknown[], Result>(callback: (...args: Args) => Result) => callback,
    close: vi.fn(dispose),
    cleanup: (cleanup: () => void) => cleanups.push(cleanup),
    dispose,
  };
}

/** Open a toolbar item's menu and draw its mount, as the toolbar popover does. */
function openMenu(s: Setup, id: string) {
  s.toolbar.get(id)!.run("v");
  const controls: readonly Control[] = s.opened.at(-1)!.controls;
  expect(controls.map((control) => control.kind)).toEqual(["mount"]);
  const root = new Element();
  const ctx = context();
  renderControls(root as unknown as HTMLElement, controls, ctx);
  return { root, ctx };
}

const headings = (root: FakeEl) =>
  root.findAll("finenotes-x-sticker-group").map((group) => group.children[0]!.text);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("stickers plugin", () => {
  it("lists Favourites, built-in categories and the user's collections, with the folder hint", async () => {
    const s = await setup();
    const { root } = openMenu(s, "stickers/stickers");
    expect(root.find("finenotes-x-plugin-mount")!.hasClass("finenotes-x-plugin-picker")).toBe(true);
    expect(headings(root)).toEqual([
      "Favourites",
      "Arrows",
      "Labels",
      "Tape",
      "Icons",
      "Doodles",
      "My stickers",
      "Zoo",
    ]);
    const zoo = root.findAll("finenotes-x-sticker-group").at(-1)!;
    expect(
      zoo.findAll("finenotes-x-sticker-cell").map((cell) => (cell as Element).attrs["aria-label"]),
    ).toEqual(["a", "b"]);
    expect(root.find("finenotes-x-sticker-hint")!.text).toBe(
      "Your own stickers live in “Stickers”: one folder per collection.",
    );
    const favourite = root.find("finenotes-x-sticker-grid")!.children[0] as Element;
    expect(favourite.hasClass("is-favorite")).toBe(true);
    expect(favourite.attrs["aria-label"]).toMatch(/, favourite$/);
    expect(favourite.attrs.title).toMatch(/ — hold to toggle favourite$/);
    const swatches = root.findAll("finenotes-x-sticker-swatch") as Element[];
    expect(swatches.map((swatch) => swatch.attrs["aria-label"])).toEqual(
      PALETTE.filter((color) => color !== "#ffffff").map((color) => `Colour ${color}`),
    );

    s.setListing(null);
    const empty = openMenu(s, "stickers/stickers").root;
    expect(empty.find("finenotes-x-sticker-hint")!.text).toBe(
      "Lasso anything and choose “Save as sticker” to start your own collection in “Stickers”.",
    );
    await s.host.dispose();
  });

  it("toggles a favourite on a 550 ms hold, saves it to stickerFavorites, and never inserts on hold", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const s = await setup({ favorites: [] });
    const { root, ctx } = openMenu(s, "stickers/stickers");
    const cell = root.find("finenotes-x-sticker-cell")!;
    cell.dispatch("pointerdown", { button: 0, clientX: 0, clientY: 0 });
    vi.advanceTimersByTime(FAVORITE_HOLD_MS - 1);
    expect(s.write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(cell.hasClass("is-favorite")).toBe(true);
    cell.dispatch("pointerup");
    cell.dispatch("click");
    expect(s.ports.insertSvg).not.toHaveBeenCalled();
    expect(ctx.close).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(s.write).toHaveBeenCalledOnce());
    expect(s.settings.stickerFavorites).toEqual([`builtin:${STICKERS[0]!.id}`]);
    vi.advanceTimersByTime(0);
    expect(headings(root)[0]).toBe("Favourites");

    // Moving more than 8 px cancels the hold.
    const other = root.findAll("finenotes-x-sticker-cell")[3]!;
    other.dispatch("pointerdown", { button: 0, clientX: 0, clientY: 0 });
    other.dispatch("pointermove", { clientX: 9, clientY: 0 });
    vi.advanceTimersByTime(FAVORITE_HOLD_MS);
    expect(s.write).toHaveBeenCalledOnce();
    expect(other.dispatch("contextmenu").defaultPrevented).toBe(true);

    // Closing the panel clears every timer.
    other.dispatch("pointerdown", { button: 0, clientX: 0, clientY: 0 });
    ctx.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(root.find("finenotes-x-sticker-cell")).toBeUndefined();
    await s.host.dispose();
  });

  it("closes the menu, then places a built-in sticker in the chosen, remembered colour", async () => {
    vi.stubGlobal("window", globalThis);
    const s = await setup();
    const { root, ctx } = openMenu(s, "stickers/stickers");
    const red = root.findAll("finenotes-x-sticker-swatch")[0]! as Element;
    red.dispatch("click");
    const color = red.attrs["aria-label"]!.replace("Colour ", "");
    const active = root.find("finenotes-x-sticker-swatch")! as Element;
    expect(active.hasClass("is-active")).toBe(true);
    expect(active.attrs["aria-pressed"]).toBe("true");
    const sticker = STICKERS.find((item) => item.id === "arrow-loop")!;
    root.find("finenotes-x-sticker-cell")!.dispatch("click");
    expect(ctx.close).toHaveBeenCalledOnce();
    await vi.waitFor(() => expect(s.ports.insertSvg).toHaveBeenCalledOnce());
    expect(s.ports.insertSvg).toHaveBeenCalledWith(
      "v",
      stickerSvg(sticker, color),
      stickerFileName(sticker, color),
      { at: null, sticky: null },
    );
    // The colour is remembered for the session.
    const again = openMenu(s, "stickers/stickers").root;
    expect((again.findAll("finenotes-x-sticker-swatch")[0] as Element).attrs["aria-pressed"]).toBe(
      "true",
    );
    await s.host.dispose();
  });

  it("places a picture of the user's collection through the host library", async () => {
    const s = await setup();
    const { root } = openMenu(s, "stickers/stickers");
    const zoo = root.findAll("finenotes-x-sticker-group").at(-1)!;
    zoo.find("finenotes-x-sticker-cell")!.dispatch("click");
    await vi.waitFor(() => expect(s.ports.insertFile).toHaveBeenCalledOnce());
    expect(s.ports.insertFile).toHaveBeenCalledWith(
      "v",
      "Stickers/Zoo/a.png",
      { at: null, sticky: null },
      expect.any(Function),
    );
    await s.host.dispose();
  });

  it("says when a sticker could not be inserted", async () => {
    const s = await setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    s.ports.insertFile.mockRejectedValueOnce(new Error("disk"));
    const { root } = openMenu(s, "stickers/stickers");
    root
      .findAll("finenotes-x-sticker-group")
      .at(-1)!
      .find("finenotes-x-sticker-cell")!
      .dispatch("click");
    await vi.waitFor(() => expect(s.notice).toHaveBeenCalledWith("Couldn't insert that sticker."));
    expect(error).toHaveBeenCalledWith("FolioWorks: sticker insertion failed", expect.any(Error));
    expect(s.report).not.toHaveBeenCalled();
    error.mockRestore();
    await s.host.dispose();
  });

  it("keeps the sticky-note type, colour and opacity, and places it as a sticky note", async () => {
    const s = await setup();
    const { root, ctx } = openMenu(s, "stickers/sticky-notes");
    root.findAll("finenotes-x-sticker-tab")[1]!.dispatch("click");
    root.findAll("finenotes-x-sticker-swatch")[2]!.dispatch("click");
    const slider = root
      .find("finenotes-x-sticky-opacity")!
      .children.find((el) => el.tag === "input") as Element;
    expect(slider.attrs).toMatchObject({ min: "10", max: "100", step: "5", value: "90" });
    slider.value = "35";
    slider.dispatch("input");
    expect(root.find("finenotes-x-sticky-opacity")!.children[0]!.text).toBe("Opacity 35%");
    const insert = root.find("finenotes-x-sticker-cell")! as Element;
    expect(insert.attrs["aria-label"]).toBe("Insert index tab");
    insert.dispatch("click");
    expect(ctx.close).toHaveBeenCalledOnce();
    const color = STICKY_NOTE_COLORS[2];
    await vi.waitFor(() =>
      expect(s.ports.insertSvg).toHaveBeenCalledWith(
        "v",
        stickyNoteSvg(color, "index-tab", 0.35),
        stickyNoteFileName(color, "index-tab"),
        { at: null, sticky: { color, type: "index-tab" } },
      ),
    );
    await s.host.dispose();
  });

  it("fills the radial pen menu's sticker and sticky-note palettes", async () => {
    const s = await setup();
    const stickers = s.companion.items("stickers", "v", { color: "#123456" });
    expect(stickers).toHaveLength(24);
    expect(stickers[0]).toEqual({
      id: STICKERS[0]!.id,
      label: STICKERS[0]!.name,
      svg: stickerSvg(STICKERS[0]!, "#123456"),
    });
    s.companion.choose("stickers", "v", STICKERS[0]!.id, null, { color: "#123456" });
    await vi.waitFor(() =>
      expect(s.ports.insertSvg).toHaveBeenCalledWith(
        "v",
        stickerSvg(STICKERS[0]!, "#123456"),
        stickerFileName(STICKERS[0]!, "#123456"),
        { at: null, sticky: null },
      ),
    );
    const notes = s.companion.items("sticky", "v", { color: "#123456" });
    expect(notes.map((note) => note.color)).toEqual([...STICKY_NOTE_COLORS]);
    expect(notes[0]).toMatchObject({
      label: "Peel off sticky note",
      svg: stickyNoteSvg(notes[0]!.color!),
    });
    s.companion.choose("sticky", "v", notes[1]!.id, { x: 10, y: 20 }, { color: "#123456" });
    await vi.waitFor(() =>
      expect(s.ports.insertSvg).toHaveBeenLastCalledWith(
        "v",
        stickyNoteSvg(STICKY_NOTE_COLORS[1]),
        stickyNoteFileName(STICKY_NOTE_COLORS[1]),
        { at: { x: 10, y: 20 }, sticky: { color: STICKY_NOTE_COLORS[1], type: "note" } },
      ),
    );
    await s.host.dispose();
  });

  it("offers Save as sticker, and takes every contribution away when disabled and back when enabled", async () => {
    const s = await setup();
    expect(s.selection.get("stickers")).toEqual({
      pluginId: "stickers",
      library: "stickers",
      collection: "My stickers",
    });
    const changed = vi.fn();
    s.companion.subscribe(changed);
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const { root, ctx } = openMenu(s, "stickers/stickers");
    root
      .find("finenotes-x-sticker-cell")!
      .dispatch("pointerdown", { button: 0, clientX: 0, clientY: 0 });
    await s.host.disable("stickers");
    expect(s.toolbar.get("stickers/stickers")).toBeUndefined();
    expect(s.toolbar.get("stickers/sticky-notes")).toBeUndefined();
    expect(s.companion.has("stickers")).toBe(false);
    expect(s.companion.has("sticky")).toBe(false);
    expect(s.companion.items("stickers", "v", { color: "#000000" })).toEqual([]);
    expect(s.selection.has("stickers")).toBe(false);
    expect(changed).toHaveBeenCalled();
    // A panel still open when the plugin stops cleans up when it closes.
    ctx.dispose();
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
    await s.host.enable("stickers");
    expect(s.toolbar.get("stickers/stickers")?.legacyToolbarId).toBe("stickers");
    expect(s.toolbar.get("stickers/sticky-notes")?.legacyToolbarId).toBe("sticky-notes");
    expect(s.companion.has("sticky")).toBe(true);
    expect(s.selection.has("stickers")).toBe(true);
    expect(s.report).not.toHaveBeenCalled();
    await s.host.dispose();
  });

  it("builds collections like before: sorted, empty ones dropped, a 'My stickers' folder wins", () => {
    const listing = (folders: LibraryListing["folders"]): LibraryListing => ({
      folder: "S",
      images: [image("S/z.png"), image("S/a.png")],
      folders,
    });
    expect(stickerCollections(listing([]))).toEqual([
      { name: "My stickers", images: [image("S/a.png"), image("S/z.png")] },
    ]);
    expect(
      stickerCollections(listing([{ name: "My stickers", path: "S/My stickers", images: [] }])),
    ).toEqual([]);
    expect(
      stickerCollections(
        listing([
          { name: "b", path: "S/b", images: [image("S/b/x.png")] },
          { name: "a", path: "S/a", images: [image("S/a/x.png")] },
        ]),
      ).map((collection) => collection.name),
    ).toEqual(["a", "b", "My stickers"]);
  });

  it("only offers SVG the host accepts", () => {
    for (const sticker of STICKERS) {
      expect(isSafeSvg(stickerSvg(sticker, "#123456"))).toBe(true);
      expect(stickerFileName(sticker, "#123456")).not.toMatch(/[/\\]/);
    }
    for (const color of STICKY_NOTE_COLORS) {
      for (const type of ["note", "index-tab"] as const) {
        expect(isSafeSvg(stickyNoteSvg(color, type, 0.5))).toBe(true);
      }
    }
  });
});

/** A plugin that hands its context to the test; `id` decides which reservations apply. */
function probe(
  id: string,
  capabilities: PluginDefinition["manifest"]["capabilities"],
  activate: (context: PluginContext, view: () => ViewContext) => void,
): PluginDefinition {
  return {
    manifest: { id, name: "Probe", version: "1.0.0", api: "^0.2.0", capabilities },
    create: () => ({
      activate: (context) => {
        let current!: ViewContext;
        context.onView((view) => {
          current = view;
        });
        activate(context, () => current);
      },
    }),
  };
}

async function serviceHost(definition: PluginDefinition) {
  const ports = {
    ready: vi.fn(() => true),
    folder: () => "Stickers",
    list: () => null,
    insertSvg: vi.fn(async () => true),
    insertFile: vi.fn(
      async (_view: string, _path: string, _placement: unknown, _current: () => boolean) => true,
    ),
    selection: new SelectionSaveRegistry(),
  } satisfies ContentPorts;
  const settings: Record<string, unknown> = { stickerFolder: "", stickerFavorites: "junk" };
  const companion = new CompanionPaletteRegistry();
  const toolbar = new ToolbarRegistry();
  const opened: Parameters<ToolPorts["openOptions"]>[0][] = [];
  const report = vi.fn();
  const host = new PluginHost({
    definitions: [definition],
    services: {
      ui: uiProvider({
        toolbar,
        commands: new CommandRegistry({ add: vi.fn(), remove: vi.fn() }, () => null),
        dialogs: { open: () => ({ dispose: vi.fn() }) },
        notice: vi.fn(),
        openOptions: (menu) => {
          opened.push(menu);
          return { dispose: vi.fn() };
        },
        companion,
      }),
      content: contentProvider(ports),
      preferences: preferenceProvider({
        read: (key) => settings[key],
        write: async (key, value) => {
          settings[key] = value;
        },
      }),
    },
    report,
  });
  await host.start();
  host.openView("v", "document");
  return { host, ports, settings, companion, toolbar, opened, report };
}

const ALL: PluginDefinition["manifest"]["capabilities"] = ["ui", "content", "preferences"];
const code = (name: string) => expect.objectContaining({ code: name });

describe("content, preferences and companion palette services", () => {
  it("reserves libraries, preferences and palettes for the stickers plugin", async () => {
    let check!: () => Promise<void>;
    const t = await serviceHost(
      probe("probe", ALL, (context, view) => {
        const content = context.service("content");
        const preferences = context.service("preferences");
        const ui = context.service("ui");
        check = async () => {
          const denied = code("PermissionDenied");
          expect(() => content.library("stickers")).toThrow(denied);
          const path = "Stickers/a.png";
          await expect(
            content.insertImage(view(), { kind: "library", library: "stickers", path }),
          ).rejects.toEqual(denied);
          expect(() =>
            content.offerSelectionSave({ library: "stickers", collection: "x" }),
          ).toThrow(denied);
          expect(() => preferences.get("stickerFavorites")).toThrow(denied);
          await expect(preferences.set("stickerFavorites", [])).rejects.toEqual(denied);
          expect(() =>
            ui.companionPalette({ slot: "sticky", items: () => [], choose: () => {} }),
          ).toThrow(denied);
        };
      }),
    );
    await check();
    expect(t.ports.insertFile).not.toHaveBeenCalled();
    await t.host.dispose();
  });

  it("checks what a plugin places and saves, and refuses stale views", async () => {
    let content!: ContentService;
    let preferences!: PreferenceService;
    let view!: () => ViewContext;
    const t = await serviceHost(
      probe("stickers", ALL, (context, current) => {
        content = context.service("content");
        preferences = context.service("preferences");
        view = current;
      }),
    );
    const invalid = code("InvalidInput");
    const svg = (text: string) =>
      content.insertImage(view(), { kind: "svg", svg: text, name: "n" });
    await expect(svg("<div/>")).rejects.toEqual(invalid);
    await expect(svg("<svg><script>alert(1)</script></svg>")).rejects.toEqual(invalid);
    await expect(svg('<svg onload="x()"></svg>')).rejects.toEqual(invalid);
    await expect(svg('<svg><a href="javascript:x()"/></svg>')).rejects.toEqual(invalid);
    await expect(svg("<svg><foreignObject/></svg>")).rejects.toEqual(invalid);
    await expect(
      content.insertImage(view(), { kind: "svg", svg: "<svg/>", name: "../x" }),
    ).rejects.toEqual(invalid);
    for (const path of ["Other/a.png", "Stickers/../a.png", "Stickers/a.txt", "Stickers"]) {
      await expect(
        content.insertImage(view(), { kind: "library", library: "stickers", path }),
      ).rejects.toEqual(invalid);
    }
    const note = { kind: "svg", svg: "<svg/>", name: "n" } as const;
    await expect(content.insertImage(view(), note, { sticky: { color: "red" } })).rejects.toEqual(
      invalid,
    );
    await expect(
      content.insertImage(view(), note, { at: { x: Number.NaN, y: 0 } }),
    ).rejects.toEqual(invalid);
    expect(() => content.offerSelectionSave({ library: "stickers", collection: "a/b" })).toThrow(
      invalid,
    );
    expect(t.ports.insertSvg).not.toHaveBeenCalled();
    expect(t.ports.insertFile).not.toHaveBeenCalled();
    // A blank folder setting means the default folder.
    expect(content.library("stickers")).toEqual({ folder: "Stickers", images: [], folders: [] });

    const path = "Stickers/a.png";
    await expect(
      content.insertImage(view(), { kind: "library", library: "stickers", path }),
    ).resolves.toBe(true);
    const current = t.ports.insertFile.mock.calls[0]![3];
    expect(current()).toBe(true);

    const offer = content.offerSelectionSave({ library: "stickers", collection: "Mine" });
    expect(() => content.offerSelectionSave({ library: "stickers", collection: "Other" })).toThrow(
      code("DuplicateContribution"),
    );
    offer.dispose();
    expect(t.ports.selection.has("stickers")).toBe(false);

    expect(preferences.get("stickerFolder")).toBe("FineNotesX stickers");
    expect(preferences.get("stickerFavorites")).toEqual([]);
    await preferences.set("stickerFolder", "Elsewhere");
    expect(t.settings.stickerFolder).toBe("Elsewhere");
    await expect(preferences.set("stickerFavorites", [1] as unknown as string[])).rejects.toEqual(
      invalid,
    );
    const ids = ["builtin:star"];
    await preferences.set("stickerFavorites", ids);
    ids.push("later");
    expect(t.settings.stickerFavorites).toEqual(["builtin:star"]);

    const old = view();
    t.host.changeViewDocument("v", "another");
    expect(current()).toBe(false);
    await expect(content.insertImage(old, note)).rejects.toEqual(code("StaleContext"));
    t.ports.ready.mockReturnValue(false);
    await expect(content.insertImage(view(), note)).rejects.toEqual(code("Unsupported"));
    await t.host.disable("stickers");
    await expect(preferences.set("stickerFavorites", [])).rejects.toEqual(code("StaleContext"));
    await t.host.dispose();
  });

  it("refuses an invalid mount control", async () => {
    const t = await serviceHost(
      probe("probe", ["ui"], (context) => {
        context.service("ui").toolbar({
          id: "probe/bad",
          label: "Bad",
          icon: "x",
          action: { menu: () => [{ kind: "mount", id: "", render: () => {} }] },
        });
      }),
    );
    t.toolbar.get("probe/bad")!.run("v");
    expect(t.opened).toHaveLength(0);
    await vi.waitFor(() => expect(t.report).toHaveBeenCalled());
    expect(t.report.mock.calls[0]![0].error).toEqual(code("InvalidInput"));
    await t.host.dispose();
  });

  it("stops a plugin whose palette choices are invalid", async () => {
    const t = await serviceHost(
      probe("stickers", ["ui"], (context) => {
        context.service("ui").companionPalette({
          slot: "sticky",
          items: () => [{ id: "a", label: "A", svg: "<svg/>" }],
          choose: () => {},
        });
      }),
    );
    expect(t.companion.has("sticky")).toBe(true);
    expect(t.companion.items("sticky", "v", { color: "#000000" })).toEqual([]);
    expect(t.report.mock.calls[0]![0].error).toEqual(code("InvalidInput"));
    await vi.waitFor(() => expect(t.host.status("stickers")?.state).toBe("failed"));
    expect(t.companion.has("sticky")).toBe(false);
    await t.host.dispose();
  });
});
