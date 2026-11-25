import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeEl } from "../fakes/obsidian";

vi.mock("obsidian", () => import("../fakes/obsidian"));

const { mountTemplateBrowser, templateCatalogue } = await import("../../src/ui/template-widgets");
const { PAPER_COLORS, PAGE_SIZES, TEMPLATE_SECTIONS } = await import("../../src/model/templates");

/** An element whose canvases have no 2D context, so previews only size themselves. */
class Element extends FakeEl {
  width = 0;
  height = 0;
  open = false;
  getContext(): null {
    return null;
  }
  override createEl(tag: string, info?: string | { cls?: string; text?: string }): Element {
    const child = new Element(tag, info);
    this.append(child);
    return child;
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const options = () => ({
  selected: "ruled-narrow",
  onSelect: vi.fn(),
  onActivate: vi.fn(),
  onRemoved: vi.fn(),
});

describe("template widgets", () => {
  it("lists the host's paper colours and style steps as plain data", () => {
    const catalogue = templateCatalogue();
    expect(catalogue.paperColors.map((color) => color.id)).toEqual(
      PAPER_COLORS.map((color) => color.id),
    );
    expect(catalogue.spacingSteps.some((step) => step.k === 1)).toBe(true);
    expect(catalogue.ruleSwatches.some((swatch) => swatch.color === null)).toBe(true);
  });

  it("reports built-in choices, shows a library paper by dimming the built-in ones, and repaints at the chosen size", () => {
    vi.stubGlobal("window", { devicePixelRatio: 1 });
    const root = new Element();
    const given = options();
    const geometry = { width: 300, height: 600 };
    const browser = mountTemplateBrowser(
      root as unknown as HTMLElement,
      undefined,
      geometry,
      given,
    );
    const cards = root.findAll("finenotes-x-template-card");
    const rulings = TEMPLATE_SECTIONS.flatMap((section) => section.templates);
    expect(cards).toHaveLength(rulings.length);
    const lined = cards[rulings.findIndex((template) => template.ruling === "ruled-narrow")]!;
    expect(lined.hasClass("is-selected")).toBe(true);

    const squared = cards[rulings.findIndex((template) => template.ruling === "squared")]!;
    squared.dispatch("click");
    expect(given.onSelect).toHaveBeenLastCalledWith({ kind: "built-in", ruling: "squared" });
    squared.dispatch("dblclick");
    expect(given.onActivate).toHaveBeenLastCalledWith({ kind: "built-in", ruling: "squared" });

    browser.show({ kind: "library", entry: {} });
    expect(cards.some((card) => card.hasClass("is-selected"))).toBe(false);
    browser.show({ kind: "built-in", ruling: "ruled-narrow" });
    expect(lined.hasClass("is-selected")).toBe(true);
    expect(squared.hasClass("is-selected")).toBe(false);

    const canvas = lined.find("finenotes-x-template-preview") as Element;
    browser.repaint({ color: "white", style: {} }, { sizeId: "keep", landscape: false });
    expect(canvas.height / canvas.width).toBeCloseTo(2, 1);
    const size = PAGE_SIZES.find((entry) => entry.width !== entry.height)!;
    browser.repaint({ color: "white", style: {} }, { sizeId: size.id, landscape: true });
    expect(canvas.width).toBeGreaterThan(canvas.height);
    browser.dispose();
  });
});
