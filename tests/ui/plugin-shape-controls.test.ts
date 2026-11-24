import { describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";
import type { Control, GridSize, ShapeMode } from "../../src/sdk";

vi.mock("obsidian", () => import("../fakes/obsidian"));
const { renderControls } = await import("../../src/ui/plugin-dialog");

type Info = string | { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
class Element extends FakeEl {
  ownerDocument = fakeDocument;
  override createEl(tag: string, info?: Info): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [name, value] of Object.entries(info.attr)) child.setAttribute(name, value);
    }
    this.append(child);
    return child;
  }
}
const fakeDocument = { createElementNS: (_namespace: string, tag: string) => new Element(tag) };

function context(
  extra: {
    openSubmenu?: (anchor: HTMLElement, label: string, controls: readonly Control[]) => void;
    close?: () => void;
  } = {},
) {
  const updates = new Set<() => void>();
  return {
    app: {} as never,
    owner: {} as never,
    guard: <Args extends unknown[], Result>(fn: (...args: Args) => Result) => fn,
    ...extra,
    watch: (update: () => void) => updates.add(update),
    refresh: () => {
      for (const update of updates) update();
    },
  };
}

describe("SDK shape controls", () => {
  it("selects the table first and anchors its picker to the table button on reselect", () => {
    let mode: ShapeMode = "rect";
    const openSubmenu = vi.fn();
    const root = new Element();
    const ctx = context({ openSubmenu });
    const tableOptions: Control[] = [{ kind: "note", id: "hint", text: "Table" }];
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "shape-presets",
          id: "shapes",
          groups: [[{ id: "rect", label: "Square" }], [{ id: "table", label: "Table" }]],
          read: () => ({ mode, tableSize: { rows: 3, cols: 4 } }),
          change: (value) => {
            mode = value;
          },
          tableOptions,
        },
      ],
      ctx,
    );
    const buttons = root.findAll("finenotes-x-shape");
    const table = buttons[1]!;
    expect(table.attrs["aria-label"]).toContain("3 × 4");
    table.dispatch("click");
    expect(mode).toBe("table");
    expect(table.attrs["aria-pressed"]).toBe("true");
    expect(openSubmenu).not.toHaveBeenCalled();
    table.dispatch("click");
    expect(openSubmenu).toHaveBeenCalledWith(table, "Table size", tableOptions);
  });

  it("previews grid size on focus or hover and commits the chosen size", () => {
    let size: GridSize = { rows: 3, cols: 3 };
    const close = vi.fn();
    const root = new Element();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "grid-size",
          id: "size",
          label: "Table",
          rows: 8,
          columns: 8,
          read: () => size,
          change: (value) => {
            size = value;
          },
        },
      ],
      context({ close }),
    );
    const grid = root.find("finenotes-x-table-grid")!;
    expect(grid.children).toHaveLength(64);
    const cell = grid.children[(4 - 1) * 8 + (6 - 1)]!;
    cell.dispatch("focus");
    expect(root.textContent).toContain("4 × 6");
    expect(grid.children.filter((button) => button.hasClass("is-picked"))).toHaveLength(24);
    grid.dispatch("pointerleave");
    expect(root.textContent).toContain("3 × 3");
    cell.dispatch("pointerenter");
    cell.dispatch("click");
    expect(size).toEqual({ rows: 4, cols: 6 });
    expect(close).toHaveBeenCalledOnce();
  });

  it("keeps shape style choices open and updates their pressed state", () => {
    let selected = "none";
    const root = new Element();
    const ctx = context();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "shape-style-choices",
          id: "fill",
          label: "Fill",
          choices: [
            { id: "none", label: "No fill", graphic: { kind: "fill", value: "none" } },
            { id: "soft", label: "Soft fill", graphic: { kind: "fill", value: "soft" } },
          ],
          read: () => ({ selected, color: "#e03131" }),
          change: (value) => {
            selected = value;
          },
        },
      ],
      ctx,
    );
    const choices = root.findAll("finenotes-x-text-option");
    choices[1]!.dispatch("click");
    expect(selected).toBe("soft");
    expect(choices[0]!.attrs["aria-pressed"]).toBe("false");
    expect(choices[1]!.attrs["aria-pressed"]).toBe("true");
  });

  it("anchors the shared color picker to its own invoking control", () => {
    const openSubmenu = vi.fn();
    const root = new Element();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "color-picker",
          id: "color",
          label: "Shape colour",
          read: () => ({ current: "#000000", extra: [], recent: [], notebook: [] }),
          change: () => {},
        },
      ],
      context({ openSubmenu }),
    );
    const button = root.find("finenotes-x-shape-color")!;
    button.dispatch("click");
    expect(openSubmenu).toHaveBeenCalledWith(button, "Shape colour", [
      expect.objectContaining({ kind: "color-picker", presentation: "detail" }),
    ]);
  });
});
