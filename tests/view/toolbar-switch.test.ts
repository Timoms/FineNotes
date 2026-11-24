/**
 * A host-rendered switch row flips on every tap without rebuilding its menu.
 */

import { describe, expect, it, vi } from "vitest";
vi.mock("obsidian", () => import("./fake-obsidian"));
const { renderCompactToggle } = await import("../../src/ui/plugin-tool-controls");

/** Just enough of an element for `switchRow`. */
function fakeRow() {
  const classes = new Set<string>();
  const attrs: Record<string, string> = {};
  let click: (() => void) | undefined;
  const span = { createSpan: () => span };
  const row = {
    createSpan: () => span,
    toggleClass: (cls: string, on: boolean) => (on ? classes.add(cls) : classes.delete(cls)),
    setAttribute: (name: string, value: string) => (attrs[name] = value),
    addEventListener: (_type: string, handler: () => void) => (click = handler),
  };
  return {
    parent: { createEl: () => row },
    tap: () => click?.(),
    on: () => classes.has("is-on"),
    attrs,
  };
}

describe("switch rows", () => {
  it("flip and show it on each tap, without the popover redrawing", () => {
    const el = fakeRow();
    const changes: boolean[] = [];
    let value = false;
    renderCompactToggle(
      el.parent as unknown as HTMLElement,
      {
        kind: "toggle",
        id: "header",
        label: "Header row",
        presentation: "switch",
        read: () => value,
        change: (on) => {
          value = on;
          changes.push(on);
        },
      },
      { guard: (fn) => fn },
    );
    expect(el.on()).toBe(false);
    el.tap();
    expect(el.on()).toBe(true);
    expect(el.attrs["aria-checked"]).toBe("true");
    el.tap();
    expect(el.on()).toBe(false);
    expect(el.attrs["aria-checked"]).toBe("false");
    expect(changes).toEqual([true, false]);
  });
});
