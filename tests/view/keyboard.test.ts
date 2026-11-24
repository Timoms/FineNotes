import { afterEach, describe, expect, it, vi } from "vitest";
import { keyboardHeight } from "../../src/view/keyboard";

afterEach(() => vi.unstubAllGlobals());

describe("keyboard height", () => {
  it("uses the owner window's inherited keyboard height", () => {
    const body = {};
    const getComputedStyle = vi.fn(() => ({ getPropertyValue: () => "240px" }));
    const doc = { body, defaultView: { getComputedStyle } } as unknown as Document;

    expect(keyboardHeight(doc)).toBe(240);
    expect(getComputedStyle).toHaveBeenCalledWith(body);
  });

  it("keeps the existing default document behavior", () => {
    const body = {};
    vi.stubGlobal("document", { body });
    vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "not a height" }));

    expect(keyboardHeight()).toBe(0);
  });
});
