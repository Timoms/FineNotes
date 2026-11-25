import { describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";
import type { Control } from "../../src/sdk";

vi.mock("obsidian", () => import("../fakes/obsidian"));
const { renderControls } = await import("../../src/ui/plugin-dialog");

type Info = string | { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
class Element extends FakeEl {
  ownerDocument = fakeDocument;
  override getBoundingClientRect() {
    return { left: 0, right: 100, top: 0, bottom: 20, width: 100, height: 20 };
  }
  override createEl(tag: string, info?: Info): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr)
      for (const [name, value] of Object.entries(info.attr)) child.setAttribute(name, value);
    this.append(child);
    return child;
  }
}
const fakeDocument = { createElementNS: (_namespace: string, tag: string) => new Element(tag) };

function context() {
  const updates = new Set<() => void>();
  const disposers: (() => void)[] = [];
  return {
    app: {} as never,
    owner: {} as never,
    guard: <Args extends unknown[], Result>(callback: (...args: Args) => Result) => callback,
    watch: (update: () => void) => {
      updates.add(update);
    },
    refresh: () => {
      for (const update of updates) update();
    },
    cleanup: (dispose: () => void) => {
      disposers.push(dispose);
    },
    dispose: () => {
      for (const dispose of disposers.splice(0)) dispose();
    },
    openSubmenu: vi.fn(),
    close: vi.fn(),
  };
}

describe("SDK text controls", () => {
  it("anchors nested formatting to its live control without replacing the invoker", () => {
    const root = new Element();
    const ctx = context();
    let active = false;
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "submenu",
          id: "format",
          label: "Formatting",
          presentation: "text",
          textGraphic: () => ({ kind: "format", active }),
          children: [{ kind: "note", id: "hint", text: "Format" }],
        },
      ],
      ctx,
    );
    const button = root.find("finenotes-x-text-control")!;
    button.dispatch("click");
    expect(ctx.openSubmenu).toHaveBeenCalledWith(button, "Formatting", [
      expect.objectContaining({ id: "hint" }),
    ]);
    active = true;
    ctx.refresh();
    expect(root.find("finenotes-x-text-control")).toBe(button);
    expect(button.hasClass("is-on")).toBe(true);
  });

  it("keeps multi-choice formatting open and refreshes pressed states in place", () => {
    const root = new Element();
    const ctx = context();
    const selected = new Set<string>();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "option-choices",
          id: "format",
          label: "Formatting",
          layout: "row",
          choices: [
            { id: "bold", label: "Bold", text: "B" },
            { id: "italic", label: "Italic", text: "I" },
          ],
          read: () => [...selected],
          change: (id) => {
            selected.add(id);
          },
        },
      ],
      ctx,
    );
    const buttons = root.findAll("finenotes-x-text-option");
    buttons[0]!.dispatch("click");
    buttons[1]!.dispatch("click");
    expect(buttons.map((button) => button.attrs["aria-pressed"])).toEqual(["true", "true"]);
    expect(root.findAll("finenotes-x-text-option")).toEqual(buttons);
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it("previews a logarithmic font size, commits only on release and rolls back an unfinished preview", () => {
    const root = new Element();
    const ctx = context();
    let size = 22;
    const preview = vi.fn();
    const change = vi.fn((next: number) => {
      size = next;
    });
    const controls: readonly Control[] = [
      {
        kind: "preview-size",
        id: "size",
        label: "Font size",
        min: 12,
        max: 400,
        steps: 1000,
        read: () => size,
        preview,
        change,
      },
    ];
    renderControls(root as unknown as HTMLElement, controls, ctx);
    const range = root.find("finenotes-x-width-range")!;
    Object.assign(range, { value: "1000" });
    range.dispatch("input");
    expect(preview).toHaveBeenLastCalledWith(400);
    expect(change).not.toHaveBeenCalled();
    expect(root.find("finenotes-x-text-size-readout")!.text).toBe("400");
    range.dispatch("change");
    expect(preview).toHaveBeenLastCalledWith(null);
    expect(change).toHaveBeenCalledExactlyOnceWith(400);
    expect(size).toBe(400);
    Object.assign(range, { value: "0" });
    range.dispatch("input");
    expect(preview).toHaveBeenLastCalledWith(12);
    ctx.dispose();
    expect(preview).toHaveBeenLastCalledWith(null);
    expect(change).toHaveBeenCalledTimes(1);
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it("slides without native focus changes and cancels a lost pointer without committing", () => {
    const root = new Element();
    const ctx = context();
    const preview = vi.fn();
    const change = vi.fn();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "preview-size",
          id: "size",
          label: "Font size",
          min: 12,
          max: 400,
          steps: 1000,
          read: () => 22,
          preview,
          change,
        },
      ],
      ctx,
    );
    const range = root.find("finenotes-x-width-range")!;
    const capture = vi.fn();
    const release = vi.fn();
    Object.assign(range, { setPointerCapture: capture, releasePointerCapture: release });
    const down = range.dispatch("pointerdown", { pointerId: 7, button: 0, clientX: 100 });
    expect(down.defaultPrevented).toBe(true);
    expect(capture).toHaveBeenCalledWith(7);
    expect(preview).toHaveBeenLastCalledWith(400);
    range.dispatch("pointercancel", { pointerId: 7 });
    expect(preview).toHaveBeenLastCalledWith(null);
    expect(change).not.toHaveBeenCalled();
    range.dispatch("pointerdown", { pointerId: 8, button: 0, clientX: 0 });
    range.dispatch("pointerup", { pointerId: 8, clientX: 100 });
    expect(release).toHaveBeenCalledWith(8);
    expect(change).toHaveBeenCalledExactlyOnceWith(400);
  });

  it("disables list controls until a box is targeted and closes single-choice menus on selection", () => {
    const root = new Element();
    const ctx = context();
    let target = false;
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "submenu",
          id: "lists",
          label: "Lists",
          presentation: "text",
          textGraphic: () => ({ kind: "list", disabled: !target }),
          children: [],
        },
        {
          kind: "option-choices",
          id: "alignment",
          label: "Alignment",
          layout: "row",
          choices: [
            { id: "left", label: "Align left", graphic: { kind: "alignment", value: "left" } },
          ],
          read: () => ["left"],
          change: vi.fn(),
          closeOnChange: true,
        },
      ],
      ctx,
    );
    const button = root.find("finenotes-x-text-control")!;
    expect(button).toHaveProperty("disabled", true);
    target = true;
    ctx.refresh();
    expect(button).toHaveProperty("disabled", false);
    root.find("finenotes-x-text-option")!.dispatch("click");
    expect(ctx.close).toHaveBeenCalledOnce();
  });
});
