import { beforeEach, describe, expect, it, vi } from "vitest";
import { FakeEl, MarkdownRenderer, Setting } from "../fakes/obsidian";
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
