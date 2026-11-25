import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEl, MarkdownRenderer, Modal, Setting } from "../fakes/obsidian";
import type { GuardedCall } from "../../src/plugin-host/ui";
import type { Control } from "../../src/sdk";

vi.mock("obsidian", () => import("../fakes/obsidian"));
const { obsidianDialogs, renderControls } = await import("../../src/ui/plugin-dialog");

/** Like the host's guard: a throwing callback is reported and yields undefined. */
const failures: unknown[] = [];
const guard: GuardedCall =
  (callback) =>
  (...args) => {
    try {
      return callback(...args);
    } catch (error) {
      failures.push(error);
      return undefined;
    }
  };

function render(controls: Control[]): { parent: FakeEl; rows: Setting[] } {
  const parent = new FakeEl("div");
  const before = Setting.created.length;
  renderControls(parent as unknown as HTMLElement, controls, {
    app: {} as never,
    owner: {} as never,
    guard,
  });
  return { parent, rows: Setting.created.slice(before) };
}

beforeEach(() => {
  failures.length = 0;
  MarkdownRenderer.rendered.length = 0;
});

describe("plugin dialog controls", () => {
  it("draws each control kind as a setting row wired to the plugin's callbacks", async () => {
    const changes: unknown[] = [];
    const { rows } = render([
      {
        kind: "group",
        id: "g",
        label: "Text",
        children: [
          {
            kind: "text",
            id: "t",
            label: "Label",
            read: () => "ENTWURF",
            change: (v) => void changes.push(v),
          },
          {
            kind: "color",
            id: "c",
            label: "Color",
            read: () => "#ff0000",
            change: (v) => void changes.push(v),
          },
        ],
      },
      {
        kind: "toggle",
        id: "o",
        label: "On",
        read: () => true,
        change: (v) => void changes.push(v),
      },
      {
        kind: "number",
        id: "n",
        label: "Size",
        min: 8,
        max: 96,
        step: 2,
        read: () => 24,
        change: (v) => void changes.push(v),
      },
      {
        kind: "select",
        id: "s",
        label: "Where",
        choices: [
          { id: "all", label: "Every page" },
          { id: "first", label: "First page" },
        ],
        read: () => "first",
        change: (v) => void changes.push(v),
      },
      { kind: "action", id: "a", label: "Reset", run: () => void changes.push("reset") },
    ]);

    const [heading, text, color, toggle, number, select, action] = rows;
    expect(heading!.settingEl.hasClass("setting-item-heading")).toBe(true);
    expect(heading!.nameEl.text).toBe("Text");
    expect(text!.texts[0]!.value).toBe("ENTWURF");
    expect(color!.colors[0]!.value).toBe("#ff0000");
    expect(toggle!.toggles[0]!.value).toBe(true);
    expect(number!.sliders[0]!.limits).toEqual([8, 96, 2]);
    expect(number!.sliders[0]!.value).toBe(24);
    expect(select!.dropdowns[0]!.options).toEqual({ all: "Every page", first: "First page" });
    expect(select!.dropdowns[0]!.value).toBe("first");

    await text!.texts[0]!.type("DRAFT");
    await color!.colors[0]!.pick("#00ff00");
    await toggle!.toggles[0]!.pick(false);
    await number!.sliders[0]!.pick(40);
    await select!.dropdowns[0]!.pick("all");
    await action!.button("Reset").click();
    expect(changes).toEqual(["DRAFT", "#00ff00", false, 40, "all", "reset"]);
  });

  it("renders markdown through Obsidian and survives a throwing read", () => {
    const { rows } = render([
      { kind: "markdown", id: "m", markdown: "## Notes" },
      {
        kind: "number",
        id: "n",
        label: "Size",
        min: 8,
        max: 96,
        step: 2,
        read: () => {
          throw new Error("broken");
        },
        change: () => undefined,
      },
    ]);
    expect(MarkdownRenderer.rendered.map((r) => r.markdown)).toEqual(["## Notes"]);
    expect(rows[0]!.sliders[0]!.value).toBe(8);
    expect(failures).toHaveLength(1);
  });

  it("opens a submenu from its actual button through the host", async () => {
    const parent = new FakeEl("div");
    const children: Control[] = [{ kind: "action", id: "reset", label: "Reset", run: () => {} }];
    const openSubmenu = vi.fn();
    const before = Setting.created.length;
    renderControls(
      parent as unknown as HTMLElement,
      [{ kind: "submenu", id: "nested", label: "More options", children }],
      { app: {} as never, owner: {} as never, guard, openSubmenu },
    );
    const button = Setting.created[before]!.button("More options");
    await button.click();
    expect(openSubmenu).toHaveBeenCalledWith(button.buttonEl, "More options", children);
    expect(button.buttonEl.attrs["aria-haspopup"]).toBe("dialog");
  });

  it("isolates an error while opening a nested submenu", async () => {
    const parent = new FakeEl("div");
    const error = new Error("could not open submenu");
    const before = Setting.created.length;
    renderControls(
      parent as unknown as HTMLElement,
      [{ kind: "submenu", id: "nested", label: "More options", children: [] }],
      {
        app: {} as never,
        owner: {} as never,
        guard,
        openSubmenu: () => {
          throw error;
        },
      },
    );
    await Setting.created[before]!.button("More options").click();
    expect(failures).toEqual([error]);
  });

  it("renders compact instrument choices and closes after an icon action", () => {
    let value = "ruler";
    class Element extends FakeEl {
      ownerDocument = { createElementNS: (_namespace: string, tag: string) => new FakeEl(tag) };
      override createEl(
        tag: string,
        info?: string | { cls?: string; text?: string; attr?: Record<string, string> },
      ): Element {
        const child = new Element(tag, info);
        if (typeof info === "object" && info.attr) {
          for (const [name, value] of Object.entries(info.attr)) child.setAttribute(name, value);
        }
        this.append(child);
        return child;
      }
    }
    const parent = new Element("div");
    const close = vi.fn();
    const hide = vi.fn();
    renderControls(
      parent as unknown as HTMLElement,
      [
        {
          kind: "action",
          id: "hide",
          label: "Hide ruler",
          icon: "eye-off",
          closeOnRun: true,
          run: hide,
        },
        {
          kind: "choice-cards",
          id: "kind",
          label: "Ruler type",
          choices: [
            { id: "ruler", label: "Straight", graphic: "ruler" },
            { id: "triangle", label: "Triangle", graphic: "triangle" },
          ],
          read: () => value,
          change: (next) => {
            value = next;
          },
        },
        {
          kind: "select",
          id: "snap",
          label: "Snapping",
          ariaLabel: "Degree snapping",
          compact: true,
          choices: [
            { id: "off", label: "Off" },
            { id: "15", label: "Every 15°" },
          ],
          read: () => "15",
          change: (next) => {
            value = next;
          },
        },
        {
          kind: "choice-cards",
          id: "mode",
          label: "Lasso type",
          showLabels: true,
          choices: [
            { id: "rect", label: "Rectangular", graphic: "selection-rect" },
            { id: "freehand", label: "Freehand", graphic: "selection-freehand" },
          ],
          read: () => value,
          change: (next) => {
            value = next;
          },
        },
        {
          kind: "note",
          id: "laser",
          text: "The trail fades and is never saved",
          icon: "pointer",
          tone: "danger",
        },
      ],
      { app: {} as never, owner: {} as never, guard, close },
    );
    const cards = parent.find("finenotes-x-ruler-types")!.children;
    expect(cards.map((card) => card.attrs["aria-pressed"])).toEqual(["true", "false"]);
    cards[1]!.dispatch("click");
    expect(value).toBe("triangle");
    expect(cards.map((card) => card.attrs["aria-pressed"])).toEqual(["false", "true"]);
    const select = parent.find("finenotes-x-ruler-setting")!.children[1]! as FakeEl & {
      value: string;
    };
    expect(select.attrs["aria-label"]).toBe("Degree snapping");
    select.value = "off";
    select.dispatch("change");
    expect(value).toBe("off");
    const selectionCards = parent.find("finenotes-x-lasso-types")!.children;
    expect(selectionCards[0]!.find("finenotes-x-lasso-type-label")!.text).toBe("Rectangular");
    selectionCards[0]!.dispatch("click");
    expect(value).toBe("rect");
    expect(selectionCards[0]!.attrs["aria-pressed"]).toBe("true");
    const note = parent.find("finenotes-x-note-with-icon")!;
    expect(note.find("finenotes-x-note-icon")!.hasClass("is-danger")).toBe(true);
    expect(note.children[1]!.text).toBe("The trail fades and is never saved");
    parent.find("finenotes-x-icon-action")!.dispatch("click");
    expect(hide).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });

  it("shows submenu controls inline in dialogs", () => {
    const { parent } = render([
      {
        kind: "submenu",
        id: "nested",
        label: "More options",
        children: [{ kind: "action", id: "reset", label: "Reset", run: () => {} }],
      },
    ]);
    expect(parent.children[0]?.tag).toBe("details");
    expect(parent.children[0]?.children[0]?.text).toBe("More options");
  });

  it("lends a mount the host's colour mixer, reporting the colour lower-case through the guard", () => {
    const used: string[] = [];
    let panel: FakeEl | null = null;
    render([
      {
        kind: "mount",
        id: "picker",
        render: (mount) => {
          panel = mount.element.createDiv() as unknown as FakeEl;
          mount.colorMixer(panel as unknown as HTMLElement, "#AABBCC", (color) => {
            used.push(color);
            throw new Error("plugin bug");
          });
        },
      },
    ]);
    expect(panel!.hasClass("finenotes-x-color-mixer")).toBe(true);
    panel!.find("finenotes-x-color-use")!.dispatch("click");
    expect(used).toEqual(["#aabbcc"]);
    expect(failures).toHaveLength(1);
  });

  it("opens a wide modal on request", () => {
    const before = Modal.made.length;
    obsidianDialogs({} as never, {} as never).open({
      title: "Paper",
      controls: [],
      width: "wide",
      guard,
      closed: () => {},
    });
    obsidianDialogs({} as never, {} as never).open({
      title: "Plain",
      controls: [],
      guard,
      closed: () => {},
    });
    const [wide, plain] = Modal.made.slice(before);
    expect(wide!.modalEl.hasClass("is-wide")).toBe(true);
    expect(plain!.modalEl.hasClass("is-wide")).toBe(false);
  });

  it("opens a titled modal whose handle closes it and reports the close", () => {
    let closed = 0;
    const handle = obsidianDialogs({} as never, {} as never).open({
      title: "Watermark",
      controls: [{ kind: "markdown", id: "m", markdown: "x" }],
      guard,
      closed: () => void closed++,
    });
    expect(MarkdownRenderer.rendered.map((r) => r.markdown)).toEqual(["x"]);
    handle.dispose();
    expect(closed).toBe(1);
  });
});
