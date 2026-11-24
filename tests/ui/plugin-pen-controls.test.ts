import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";
import type { GuardedCall } from "../../src/plugin-host/ui";
import type { Control } from "../../src/sdk";

vi.mock("obsidian", () => import("../fakes/obsidian"));
const { renderControls } = await import("../../src/ui/plugin-dialog");

const guard: GuardedCall =
  (callback) =>
  (...args) =>
    callback(...args);
type Info = string | { cls?: string; text?: string; type?: string; attr?: Record<string, string> };

class Element extends FakeEl {
  value = "";
  min = "";
  max = "";
  step = "";
  disabled = false;
  ownerDocument = fakeDocument;
  classList = { add: (name: string) => this.addClass(name) };

  override createEl(tag: string, info?: Info): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [name, value] of Object.entries(info.attr)) child.setAttribute(name, value);
    }
    this.append(child);
    return child;
  }

  override setAttribute(name: string, value: string): void {
    super.setAttribute(name, value);
    if (name === "min" || name === "max" || name === "step") this[name] = value;
  }

  removeAttribute(name: string): void {
    delete this.attrs[name];
  }
}

const fakeDocument = {
  activeElement: null,
  body: { hasClass: () => false },
  defaultView: {
    setTimeout: (callback: () => void, delay: number) => setTimeout(callback, delay),
    clearTimeout: (timer: ReturnType<typeof setTimeout>) => clearTimeout(timer),
  },
  createElementNS: (_namespace: string, tag: string) => new Element(tag),
};

function context(
  extra: {
    openSubmenu?: (anchor: HTMLElement, label: string, controls: readonly Control[]) => void;
    close?: () => void;
  } = {},
) {
  const updates = new Set<() => void>();
  const cleanups: (() => void)[] = [];
  return {
    app: {} as never,
    owner: {} as never,
    guard,
    ...extra,
    watch: (update: () => void) => updates.add(update),
    refresh: () => {
      for (const update of updates) update();
    },
    cleanup: (dispose: () => void) => cleanups.push(dispose),
    dispose: () => cleanups.forEach((dispose) => dispose()),
  };
}

afterEach(() => vi.useRealTimers());

describe("SDK pen controls", () => {
  it("keeps swatch pins, long presses and cleanup in the host control", () => {
    vi.useFakeTimers();
    let color = "#1971c2";
    let pinned = false;
    const changes: string[] = [];
    const pin = vi.fn((_slot: number, value: string | null) => {
      pinned = value !== null;
    });
    const root = new Element();
    const ctx = context();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "color-strip",
          id: "color",
          label: "Pen color hue",
          read: () => ({
            color,
            themeColor: "#000000",
            canPin: true,
            swatches: [{ color: "#e03131", slot: 2, locked: pinned }],
          }),
          change: (value) => {
            color = value;
            changes.push(value);
          },
          pin,
        },
      ],
      ctx,
    );
    const swatch = root.find("finenotes-x-swatch") as Element;
    swatch.dispatch("pointerdown");
    vi.advanceTimersByTime(650);
    swatch.dispatch("pointerup");
    swatch.dispatch("click");
    expect(pin).toHaveBeenCalledWith(2, "#e03131");
    expect(swatch.hasClass("is-locked")).toBe(true);
    expect(changes).toEqual([]);
    swatch.dispatch("click");
    expect(changes).toEqual(["#e03131"]);
    expect(swatch.hasClass("is-active")).toBe(true);
    swatch.dispatch("pointerdown");
    ctx.dispose();
    vi.advanceTimersByTime(650);
    expect(pin).toHaveBeenCalledOnce();
  });

  it("keeps a stroke-width submenu anchored and supports live and typed widths", () => {
    let width = 3;
    const openSubmenu = vi.fn();
    const close = vi.fn();
    const root = new Element();
    const ctx = context({ openSubmenu, close });
    const size: Control = {
      kind: "size-picker",
      id: "width",
      label: "Stroke width",
      appearance: "stroke",
      read: () => ({
        value: width,
        quick: [1.22, 2, width],
        presets: [1.22, 2, 3, 5],
        stops: [1.22, 2, 3, 5],
        defaultValue: 3,
        previewScale: 2,
        stroke: { style: "fountain", color: "#1971c2", scale: 1, floor: 0 },
      }),
      format: (value) => `${value} px`,
      change: (value) => {
        width = value;
      },
    };
    renderControls(root as unknown as HTMLElement, [size], ctx);
    const chevron = root.find("finenotes-x-chevron")!;
    chevron.dispatch("click");
    expect(openSubmenu).toHaveBeenCalledWith(chevron, "Stroke width", [
      expect.objectContaining({ kind: "size-picker", presentation: "detail" }),
    ]);
    const detail = openSubmenu.mock.calls[0][2] as Control[];
    const child = new Element();
    renderControls(child as unknown as HTMLElement, detail, ctx);
    const slider = child.find("finenotes-x-width-range") as Element;
    slider.value = "3";
    slider.dispatch("input");
    expect(width).toBe(5);
    const field = child.find("finenotes-x-width-field") as Element;
    field.value = "0.3";
    field.dispatch("change");
    expect(width).toBeCloseTo(1.46, 2);
    field.value = "99";
    field.dispatch("change");
    expect(field.hasClass("is-invalid")).toBe(true);
    expect(width).toBeCloseTo(1.46, 2);
    child.find("finenotes-x-sizes")!.children[1]!.dispatch("click");
    expect(width).toBe(2);
    expect(close).toHaveBeenCalledOnce();
  });

  it("updates dependent gesture switches without replacing their controls", () => {
    let enabled = false;
    let rotate = false;
    const root = new Element();
    const ctx = context();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "toggle",
          id: "lines",
          label: "Straighten lines",
          presentation: "switch",
          read: () => enabled,
          change: (value) => {
            enabled = value;
          },
        },
        {
          kind: "toggle",
          id: "rotate",
          label: "Rotate strokes to degree",
          presentation: "switch",
          read: () => rotate,
          disabled: () => !enabled,
          change: (value) => {
            rotate = value;
          },
        },
      ],
      ctx,
    );
    const [lines, rotation] = root.children as Element[];
    expect(rotation!.disabled).toBe(true);
    lines!.dispatch("click");
    expect(enabled).toBe(true);
    expect(rotation!.disabled).toBe(false);
    rotation!.dispatch("click");
    expect(rotate).toBe(true);
    expect(rotation!.attrs["aria-checked"]).toBe("true");
  });

  it("updates pen illustrations and closes the selected nested menu", () => {
    let selected = "fountain";
    let color = "#1971c2";
    const root = new Element();
    const close = vi.fn();
    const ctx = context({ close });
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "graphic-choices",
          id: "types",
          label: "Pen type",
          read: () => ({
            selected,
            choices: [
              { id: "fountain", label: "Fountain pen", style: "fountain", color },
              { id: "highlighter", label: "Highlighter", style: "highlighter", color: "#fab005" },
            ],
          }),
          change: (value) => {
            selected = value;
          },
          closeOnChange: true,
        },
      ],
      ctx,
    );
    const list = root.find("finenotes-x-plugin-graphic-choices")!;
    const firstGlyph = list.children[0]!.children[0]!;
    color = "#e03131";
    ctx.refresh();
    const updatedGlyph = list.children[0]!.children[0]!;
    expect(updatedGlyph).not.toBe(firstGlyph);
    expect(updatedGlyph.children.some((part) => part.attrs.fill === "#e03131")).toBe(true);
    list.children[1]!.dispatch("click");
    expect(selected).toBe("highlighter");
    expect(close).toHaveBeenCalledOnce();
  });

  it("shows all saved entries that match the current pen", () => {
    const root = new Element();
    renderControls(
      root as unknown as HTMLElement,
      [
        {
          kind: "graphic-choices",
          id: "saved",
          label: "Saved pens",
          read: () => ({
            selected: ["0", "1"],
            choices: [
              { id: "0", label: "Pen 1", style: "ball", color: "#e03131" },
              { id: "1", label: "Pen 2", style: "ball", color: "#e03131" },
            ],
          }),
          change: () => {},
        },
      ],
      context(),
    );
    const list = root.find("finenotes-x-plugin-graphic-choices")!;
    expect(list.children.map((button) => button.attrs["aria-pressed"])).toEqual(["true", "true"]);
  });
});
