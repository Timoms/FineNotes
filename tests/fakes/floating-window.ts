/**
 * The notebook view's `floatingWindows` port for plugin tests: each window
 * renders into a fake body (no frame), and is recorded with a way to close
 * it as its cross would.
 */

import { vi } from "vitest";
import { FakeEl } from "./obsidian";
import type { FloatingWindowRequest, HostFloatingWindow } from "../../src/plugin-host/ui";
import type { FloatingWindowMount } from "../../src/sdk";

type Info = string | { cls?: string; text?: string; attr?: Record<string, string> };

/** A fake element with what the plugin windows use: `attr`, data, pointer capture, a fixed size. */
export class WindowEl extends FakeEl {
  readonly dataset: Record<string, string> = {};
  disabled = false;
  className = "";
  scrollWidth = 0;
  clientWidth = 0;
  setPointerCapture = vi.fn();
  releasePointerCapture = vi.fn();
  removeEventListener(type: string, listener: (event: unknown) => void): void {
    const own = this.listeners[type] ?? [];
    const index = own.indexOf(listener);
    if (index >= 0) own.splice(index, 1);
  }
  querySelectorAll(): WindowEl[] {
    return [];
  }
  override createEl(tag: string, info?: Info): WindowEl {
    const child = new WindowEl(tag, info);
    if (typeof info === "object" && info.attr) {
      for (const [key, value] of Object.entries(info.attr)) child.setAttribute(key, value);
    }
    this.append(child);
    return child;
  }
  override getBoundingClientRect() {
    return { left: 0, top: 0, right: 100, bottom: 100, width: 100, height: 100 };
  }
}

/** A floating window as the notebook view opens one, without the frame. */
export interface FakeWindow {
  request: FloatingWindowRequest;
  body: WindowEl;
  overlay: WindowEl;
  close: () => void;
  isClosed: () => boolean;
}

/** The `floatingWindows` port: renders into a fake body and records each window. */
export function fakeFloatingWindows(windows: FakeWindow[]) {
  return (request: FloatingWindowRequest): HostFloatingWindow => {
    const body = new WindowEl("div");
    const overlay = new WindowEl("div");
    const cleanups: (() => void)[] = [];
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      for (const cleanup of cleanups.splice(0)) cleanup();
      request.closed();
    };
    const mount = {
      element: body,
      overlay,
      icon: vi.fn(),
      colorMixer: vi.fn(),
      close,
      onClose: (cleanup: () => void) => {
        if (closed) cleanup();
        else cleanups.push(cleanup);
      },
      guard:
        (handler: (...args: never[]) => unknown) =>
        (...args: never[]) => {
          void request.guard(handler)(...args);
        },
      refresh: () => {},
      isMinimised: () => false,
      contains: () => false,
    } as unknown as FloatingWindowMount;
    windows.push({ request, body, overlay, close, isClosed: () => closed });
    request.guard(request.render)(mount);
    return { dispose: close, raise: vi.fn() };
  };
}
