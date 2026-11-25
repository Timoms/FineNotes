import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";
import type { Control } from "../../src/sdk";

vi.mock("obsidian", async () => ({
  ...(await import("../fakes/obsidian")),
  TFolder: class {},
  TFile: class {},
}));
const { renderControls } = await import("../../src/ui/plugin-dialog");

type Info = string | { cls?: string; text?: string; type?: string; attr?: Record<string, string> };
class Element extends FakeEl {
  value = "";
  src = "";
  setPointerCapture = vi.fn();
  releasePointerCapture = vi.fn();
  override createEl(tag: string, info?: Info): Element {
    const child = new Element(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [key, value] of Object.entries(info.attr)) child.setAttribute(key, value);
      child.value = info.attr.value ?? "";
      child.src = info.attr.src ?? "";
    }
    this.append(child);
    return child;
  }
  override getBoundingClientRect() {
    return { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
  }
}

function context() {
  const cleanups: (() => void)[] = [],
    updates: (() => void)[] = [];
  const dispose = () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
  return {
    app: { vault: { getFolderByPath: () => null } } as never,
    owner: {} as never,
    guard: <Args extends unknown[], Result>(callback: (...args: Args) => Result) => callback,
    close: vi.fn(dispose),
    cleanup: (cleanup: () => void) => cleanups.push(cleanup),
    watch: (update: () => void) => updates.push(update),
    refresh: () => {
      for (const update of updates) update();
    },
    dispose,
  };
}
function render(control: Control) {
  const root = new Element(),
    ctx = context();
  renderControls(root as unknown as HTMLElement, [control], ctx);
  return { root, ctx };
}
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("SDK picker content controls", () => {
  it("keeps cover selection and recoloured previews live without replacing the invoking card", () => {
    let selected = "one",
      image = "data:image/png;base64,AAAA";
    const { root, ctx } = render({
      kind: "preview-choices",
      id: "cover",
      label: "Cover",
      read: () => ({
        selected,
        choices: [
          { id: "one", label: "One", image, group: "Classic" },
          { id: "two", label: "Two", image, group: "Patterns" },
        ],
      }),
      change: (id) => {
        selected = id;
        image = "data:image/png;base64,BBBB";
      },
    });
    const cards = root.findAll("finenotes-x-template-card");
    cards[1]!.dispatch("click");
    expect(root.findAll("finenotes-x-template-card")[1]).toBe(cards[1]);
    expect(cards.map((card) => card.attrs["aria-pressed"])).toEqual(["false", "true"]);
    expect((cards[1]!.find("finenotes-x-template-preview") as Element).src).toBe(image);
    expect(root.findAll("finenotes-x-coverpicker-heading").map((el) => el.text)).toEqual([
      "Classic",
      "Patterns",
    ]);
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it("closes template/source menus before running an action, preserving native file-picker user gestures", () => {
    const order: string[] = [];
    const { root, ctx } = render({
      kind: "menu-list",
      id: "sources",
      label: "Sources",
      groups: [
        {
          items: [
            { id: "file", label: "From files", icon: "file", enabled: true },
            {
              id: "blocked",
              label: "Disabled",
              icon: "ban",
              enabled: false,
              reason: "Needs a key",
            },
          ],
        },
      ],
      run: () => order.push("run"),
    });
    ctx.close.mockImplementation(() => {
      order.push("close");
    });
    const rows = root.findAll("finenotes-x-aimenu-row");
    rows[0]!.dispatch("click");
    expect(order).toEqual(["close", "run"]);
    expect(rows[1]!.attrs["aria-disabled"]).toBe("true");
    expect(rows[1]!.find("finenotes-x-aimenu-reason")!.text).toBe("Needs a key");
  });

  it("supports folded AI groups and multiple switch changes without dismissing the menu", () => {
    const toggle = vi.fn();
    const { root, ctx } = render({
      kind: "menu-list",
      id: "ai",
      label: "AI",
      groups: [
        {
          label: "With a key",
          folded: true,
          items: [{ id: "words", label: "Check words", icon: "check", enabled: true, on: false }],
        },
      ],
      run: vi.fn(),
      toggle,
    });
    expect(root.find("finenotes-x-plugin-menu-fold")!.tag).toBe("details");
    const row = root.find("finenotes-x-switch-row")!;
    row.dispatch("click");
    row.dispatch("click");
    expect(toggle.mock.calls).toEqual([
      ["words", true],
      ["words", false],
    ]);
    expect(row.attrs["aria-checked"]).toBe("false");
    expect(ctx.close).not.toHaveBeenCalled();
  });

  it("preserves held sticker favorites, prevents insertion on hold, and cancels all timers on cleanup", () => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    const change = vi.fn(),
      saveFavorites = vi.fn();
    const { root, ctx } = render({
      kind: "sticker-picker",
      id: "stickers",
      label: "Stickers",
      folder: "Stickers",
      favorites: [],
      change,
      saveFavorites,
    });
    const cell = root.find("finenotes-x-sticker-cell")!;
    cell.dispatch("pointerdown", { button: 0, clientX: 0, clientY: 0 });
    vi.advanceTimersByTime(550);
    cell.dispatch("pointerup");
    cell.dispatch("click");
    expect(saveFavorites).toHaveBeenCalledOnce();
    expect(change).not.toHaveBeenCalled();
    ctx.dispose();
    expect(vi.getTimerCount()).toBe(0);
    const next = render({
      kind: "sticker-picker",
      id: "stickers",
      label: "Stickers",
      folder: "Stickers",
      favorites: [],
      change,
      saveFavorites,
    });
    next.root.find("finenotes-x-sticker-cell")!.dispatch("click");
    expect(change).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "builtin",
        id: expect.any(String),
        color: expect.any(String),
      }),
    );
    expect(next.ctx.close).toHaveBeenCalledOnce();
  });

  it("retains sticky-note type, opacity and insertion controls", () => {
    const change = vi.fn();
    const { root, ctx } = render({
      kind: "sticky-note-picker",
      id: "sticky",
      label: "Sticky",
      change,
    });
    root.findAll("finenotes-x-sticker-tab")[1]!.dispatch("click");
    const opacity = root
      .find("finenotes-x-sticky-opacity")!
      .children.find((el) => el.tag === "input") as Element;
    opacity.value = "35";
    opacity.dispatch("input");
    root.find("finenotes-x-sticker-cell")!.dispatch("click");
    expect(change).toHaveBeenCalledWith("index-tab", expect.any(String), 0.35);
    expect(ctx.close).toHaveBeenCalledOnce();
  });

  it("preserves symbol tap/drag and keyboard placement, cancels drags, and removes ghosts on deactivation", () => {
    const place = vi.fn(),
      practice = vi.fn();
    const { root, ctx } = render({
      kind: "symbol-grid",
      id: "symbols",
      label: "Symbols",
      groups: [{ label: "Math", symbols: ["+"] }],
      place,
      practice,
    });
    const button = root.find("finenotes-x-math-symbol")!;
    button.dispatch("click", { detail: 0 });
    expect(place).toHaveBeenLastCalledWith("+", null);
    button.dispatch("pointerdown", { pointerId: 1, button: 0, clientX: 10, clientY: 10 });
    button.dispatch("pointermove", { pointerId: 1, clientX: 200, clientY: 100 });
    button.dispatch("pointerup", { pointerId: 1, clientX: 200, clientY: 100 });
    expect(place).toHaveBeenLastCalledWith("+", { x: 200, y: 100 });
    button.dispatch("pointerdown", { pointerId: 2, button: 0, clientX: 10, clientY: 10 });
    button.dispatch("pointercancel", { pointerId: 2 });
    expect(place).toHaveBeenCalledTimes(2);
    button.dispatch("pointerdown", { pointerId: 3, button: 0, clientX: 10, clientY: 10 });
    expect(root.find("finenotes-x-math-symbol-ghost")).toBeDefined();
    ctx.dispose();
    expect(root.find("finenotes-x-math-symbol-ghost")).toBeUndefined();
    root.find("finenotes-x-math-practice")!.dispatch("click");
    expect(practice).toHaveBeenCalledOnce();
  });
});
