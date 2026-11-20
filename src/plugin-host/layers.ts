/**
 * The `overlays` and `decorations` capabilities: things plugins paint over a
 * notebook view without touching the notebook.
 *
 * An overlay is screen chrome in viewport CSS px (a ruler); it may claim a
 * press so the page never sees it. A decoration is painted on every page on
 * screen, in page mm, so it follows scroll and zoom (a watermark). Neither
 * is saved, exported or part of undo.
 *
 * This registry only keeps what is registered, per view, with every plugin
 * callback guarded. The view's paint layer (src/view/plugin-layer.ts) asks
 * it what to draw and whom a press belongs to.
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "../sdk/errors";
import type {
  DecorationService,
  LayerHandle,
  OverlayPress,
  OverlayService,
  PageDecoration,
  PageInfo,
  PaintPrimitive,
  Point,
  ViewContext,
  ViewHandle,
  ViewportFrame,
  ViewportOverlay,
} from "../sdk/types";
import type { PluginSession } from "./host";

/** Draw at most this many primitives per layer and frame. */
export const MAX_PRIMITIVES = 2000;
/** And at most this many characters per text. */
export const MAX_TEXT_LENGTH = 500;

interface OverlayEntry {
  kind: "overlay";
  paint: (frame: ViewportFrame) => readonly PaintPrimitive[] | undefined;
  press: (point: Point, frame: ViewportFrame) => OverlayPress | null | undefined;
  guard: PluginSession["guard"];
}

interface DecorationEntry {
  kind: "decoration";
  paint: (page: PageInfo) => readonly PaintPrimitive[] | undefined;
}

type LayerEntry = OverlayEntry | DecorationEntry;

/** Every overlay and decoration, per notebook view. One per FineNotes instance. */
export class LayerRegistry {
  private readonly views = new Map<ViewHandle, LayerEntry[]>();
  private readonly listeners = new Map<ViewHandle, Set<() => void>>();

  /** Call `listener` when `view` needs a repaint. Returns what stops it. */
  subscribe(view: ViewHandle, listener: () => void): () => void {
    let set = this.listeners.get(view);
    if (!set) this.listeners.set(view, (set = new Set()));
    set.add(listener);
    return () => {
      set.delete(listener);
      if (set.size === 0) this.listeners.delete(view);
    };
  }

  /** Whether anything is painted in `view`. */
  isEmpty(view: ViewHandle): boolean {
    return (this.views.get(view)?.length ?? 0) === 0;
  }

  /** The decorations' primitives for one page, in page mm, bottom first. */
  pagePrimitives(view: ViewHandle, page: PageInfo): PaintPrimitive[] {
    const out: PaintPrimitive[] = [];
    for (const entry of this.views.get(view) ?? []) {
      if (entry.kind === "decoration") out.push(...cleanPrimitives(entry.paint(page)));
    }
    return out;
  }

  /** The overlays' primitives, in viewport px, bottom first. */
  overlayPrimitives(view: ViewHandle, frame: ViewportFrame): PaintPrimitive[] {
    const out: PaintPrimitive[] = [];
    for (const entry of this.views.get(view) ?? []) {
      if (entry.kind === "overlay") out.push(...cleanPrimitives(entry.paint(frame)));
    }
    return out;
  }

  /**
   * Offer a press to the overlays, topmost first. The first to claim it gets
   * it; its `move` and `end` are guarded like every plugin callback.
   */
  press(view: ViewHandle, point: Point, frame: ViewportFrame): OverlayPress | null {
    const entries = this.views.get(view) ?? [];
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry.kind !== "overlay") continue;
      const claimed = entry.press(point, frame);
      if (!claimed) continue;
      const move = entry.guard((at: Point) => claimed.move(at));
      const end = entry.guard(() => claimed.end());
      return { move: (at) => void move(at), end: () => void end() };
    }
    return null;
  }

  readonly overlays = (session: PluginSession): OverlayService => ({
    add: (view, overlay: ViewportOverlay) => {
      const press = overlay.press?.bind(overlay);
      return this.add(session, view, {
        kind: "overlay",
        paint: session.guard((frame: ViewportFrame) => overlay.paint(frame)),
        press: press ? session.guard(press) : () => null,
        guard: session.guard,
      });
    },
  });

  readonly decorations = (session: PluginSession): DecorationService => ({
    add: (view, decoration: PageDecoration) =>
      this.add(session, view, {
        kind: "decoration",
        paint: session.guard((page: PageInfo) => decoration.paint(page)),
      }),
  });

  private add(session: PluginSession, view: ViewContext, entry: LayerEntry): LayerHandle {
    if (!session.isCurrent(view)) {
      throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
    }
    const id = view.id;
    const install = () => {
      let list = this.views.get(id);
      if (!list) this.views.set(id, (list = []));
      list.push(entry);
      this.changed(id);
      return {
        dispose: () => {
          const current = this.views.get(id);
          const index = current?.indexOf(entry) ?? -1;
          if (!current || index < 0) return;
          current.splice(index, 1);
          if (current.length === 0) this.views.delete(id);
          this.changed(id);
        },
      };
    };
    // Owned by the view binding: it goes when the view closes or the plugin stops.
    const handle = view.resources.add(session.contribute(install));
    return {
      dispose: () => handle.dispose(),
      invalidate: () => {
        if (session.isCurrent(view)) this.changed(id);
      },
    };
  }

  private changed(view: ViewHandle): void {
    for (const listener of [...(this.listeners.get(view) ?? [])]) listener();
  }
}

/**
 * The primitives a plugin returned, with anything the host cannot draw
 * sensibly dropped: non-finite coordinates, empty paths, oversized text.
 */
export function cleanPrimitives(
  primitives: readonly PaintPrimitive[] | null | undefined,
): PaintPrimitive[] {
  if (!Array.isArray(primitives)) return [];
  const out: PaintPrimitive[] = [];
  for (const primitive of primitives.slice(0, MAX_PRIMITIVES) as PaintPrimitive[]) {
    if (isDrawable(primitive)) out.push(primitive);
  }
  return out;
}

function isDrawable(primitive: PaintPrimitive): boolean {
  if (!primitive || typeof primitive !== "object") return false;
  const finite = (value: number | undefined) => value === undefined || Number.isFinite(value);
  const point = (p: Point) => Number.isFinite(p?.x) && Number.isFinite(p?.y);
  if (!finite(primitive.opacity)) return false;
  if (primitive.kind === "path") {
    return (
      Array.isArray(primitive.points) &&
      primitive.points.length >= 2 &&
      primitive.points.every(point) &&
      finite(primitive.lineWidth)
    );
  }
  if (primitive.kind === "text") {
    return (
      typeof primitive.text === "string" &&
      primitive.text.length <= MAX_TEXT_LENGTH &&
      point(primitive.at) &&
      Number.isFinite(primitive.fontSize) &&
      primitive.fontSize > 0 &&
      finite(primitive.rotationDeg)
    );
  }
  return false;
}
