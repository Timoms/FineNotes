/**
 * The host side of `ui.floatingWindow`: a plugin's window floating over the
 * notebook view, in the same frame as the graph window
 * (`view/floating-window.ts`). The frame — title bar, close cross, resize
 * corner, minimise, staying inside the view — is FineNotes'; what is inside
 * is the plugin's, drawn into a mount as toolbar menus lend one.
 */

import { setIcon } from "obsidian";
import type { FloatingWindowMount } from "../sdk/types";
import type { FloatingWindowRequest, HostFloatingWindow } from "../plugin-host/ui";
import { FloatingWindow } from "../view/floating-window";
import { renderColorMixer } from "../view/color-picker";

/** Run every cleanup, even when one throws; a throw is logged. */
function runCleanups(cleanups: readonly (() => void)[]): void {
  for (const cleanup of cleanups) {
    try {
      cleanup();
    } catch (error) {
      console.error("FolioWorks: a plugin window cleanup failed", error);
    }
  }
}

/**
 * Open `request`'s window in `container` (the notebook view's content area)
 * and let the plugin draw into it. `setActive` shows the plugin's toolbar
 * item pressed while the window is open.
 */
export function openPluginFloatingWindow(
  container: HTMLElement,
  request: FloatingWindowRequest,
  setActive: (toolbarItem: string, active: boolean) => void,
): HostFloatingWindow {
  const cleanups: (() => void)[] = [];
  let closed = false;
  const close = (): void => {
    if (closed) return;
    closed = true;
    runCleanups(cleanups.splice(0));
    frame.destroy();
    if (request.toolbarItem) setActive(request.toolbarItem, false);
    request.closed();
  };
  const frame = new FloatingWindow({
    container,
    cls: request.className,
    title: request.title,
    label: request.label,
    closeLabel: request.closeLabel,
    minimise: request.minimise,
    min: request.min,
    firstPlace: request.firstPlace,
    place: request.place,
    savePlace: request.savePlace,
    onClose: close,
  });
  const mount: FloatingWindowMount = {
    element: frame.body,
    overlay: container,
    icon: (el, name) => setIcon(el, name),
    colorMixer: (el, initial, use) =>
      renderColorMixer(el, initial, (color) => request.guard(use)(color.toLowerCase())),
    close,
    onClose: (cleanup) => {
      if (closed) runCleanups([cleanup]);
      else cleanups.push(cleanup);
    },
    guard:
      (handler) =>
      (...args) => {
        void request.guard(handler)(...args);
      },
    // A window has no other host controls to redraw.
    refresh: () => {},
    isMinimised: () => frame.isMinimised,
    contains: (target) => target !== null && frame.el.contains(target),
  };
  if (request.toolbarItem) setActive(request.toolbarItem, true);
  request.guard(request.render)(mount);
  return { dispose: close, raise: () => frame.raise() };
}
