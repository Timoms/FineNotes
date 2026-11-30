/**
 * Reference Ruler: a straight-edge accessory over the page, to prove the
 * `overlays` service — painting in viewport px, claiming presses so the page
 * never sees them, and following the zoom. A developer preview, off unless
 * "Reference plugins" is switched on in Settings → Advanced.
 *
 * Shown and hidden per notebook view by a command (and an optional menu
 * strip action). Drag its body to move it; drag either end to turn it. Its
 * scale is in real millimetres at the current zoom.
 *
 * Not yet: strokes snapping to its edge, and two-finger turning. Those need
 * input services the SDK does not have (see PLUGIN_SDK_SPEC.md, M4 status).
 *
 * Imports nothing but the SDK.
 */

import type {
  LayerHandle,
  OverlayPress,
  PaintPrimitive,
  PluginDefinition,
  Point,
  ViewContext,
  ViewportFrame,
} from "../../sdk";

export const RULER_PLUGIN_ID = "reference-ruler";
const LENGTH_MM = 150;
/** The ruler's width, CSS px: a size for fingers, not for the page. */
const WIDTH_PX = 56;
/** How much of each end turns it rather than moves it. */
const END_FRACTION = 0.15;

/** Where the ruler is: its centre in viewport px, and its angle clockwise. */
export interface RulerPose {
  center: Point;
  angleDeg: number;
}

/** `point` in the ruler's own frame: x along its edge, y across it, from its centre. */
export function toRulerFrame(pose: RulerPose, point: Point): Point {
  const angle = (-pose.angleDeg * Math.PI) / 180;
  const dx = point.x - pose.center.x;
  const dy = point.y - pose.center.y;
  return {
    x: dx * Math.cos(angle) - dy * Math.sin(angle),
    y: dx * Math.sin(angle) + dy * Math.cos(angle),
  };
}

/** A point given in the ruler's frame, in viewport px. */
export function fromRulerFrame(pose: RulerPose, local: Point): Point {
  const angle = (pose.angleDeg * Math.PI) / 180;
  return {
    x: pose.center.x + local.x * Math.cos(angle) - local.y * Math.sin(angle),
    y: pose.center.y + local.x * Math.sin(angle) + local.y * Math.cos(angle),
  };
}

/** What a press at `point` grabs: the body, an end, or nothing. */
export function hitRuler(
  pose: RulerPose,
  frame: ViewportFrame,
  point: Point,
): "move" | "turn" | null {
  const half = (LENGTH_MM * frame.pxPerMm) / 2;
  const local = toRulerFrame(pose, point);
  if (Math.abs(local.x) > half || Math.abs(local.y) > WIDTH_PX / 2) return null;
  return Math.abs(local.x) > half * (1 - 2 * END_FRACTION) ? "turn" : "move";
}

/** The ruler as primitives: its body, a tick per mm (when they are far enough apart), and cm labels. */
export function rulerScene(pose: RulerPose, frame: ViewportFrame): PaintPrimitive[] {
  const half = (LENGTH_MM * frame.pxPerMm) / 2;
  const at = (x: number, y: number) => fromRulerFrame(pose, { x, y });
  const top = -WIDTH_PX / 2;
  const scene: PaintPrimitive[] = [
    {
      kind: "path",
      points: [at(-half, top), at(half, top), at(half, -top), at(-half, -top)],
      closed: true,
      fill: "#f4f1e8",
      stroke: "#6b6455",
      lineWidth: 1,
      opacity: 0.85,
    },
  ];
  // Millimetre ticks only once they are 3 px apart; below that, half-centimetres.
  const stepMm = frame.pxPerMm >= 3 ? 1 : 5;
  for (let mm = 0; mm <= LENGTH_MM; mm += stepMm) {
    const x = -half + mm * frame.pxPerMm;
    const length = mm % 10 === 0 ? 16 : mm % 5 === 0 ? 11 : 6;
    scene.push({
      kind: "path",
      points: [at(x, top), at(x, top + length)],
      stroke: "#3b372e",
      lineWidth: 1,
    });
    if (mm % 10 === 0 && frame.pxPerMm * 10 >= 18) {
      scene.push({
        kind: "text",
        at: at(x, top + 26),
        text: String(mm / 10),
        fontSize: 10,
        color: "#3b372e",
        rotationDeg: pose.angleDeg,
      });
    }
  }
  return scene;
}

/** The press that follows a grab: moving the body, or turning about the centre. */
export function pressRuler(
  pose: RulerPose,
  grab: "move" | "turn",
  from: Point,
  changed: () => void,
): OverlayPress {
  const start = { center: pose.center, angleDeg: pose.angleDeg };
  const startAngle = Math.atan2(from.y - start.center.y, from.x - start.center.x);
  return {
    move: (point) => {
      if (grab === "move") {
        pose.center = {
          x: start.center.x + point.x - from.x,
          y: start.center.y + point.y - from.y,
        };
      } else {
        const angle = Math.atan2(point.y - start.center.y, point.x - start.center.x);
        pose.angleDeg = start.angleDeg + ((angle - startAngle) * 180) / Math.PI;
      }
      changed();
    },
    end: () => changed(),
  };
}

export function referenceRulerPlugin(): PluginDefinition {
  return {
    manifest: {
      id: RULER_PLUGIN_ID,
      name: "Reference ruler",
      category: "Developer examples",
      icon: "ruler",
      version: "0.1.0",
      api: "^0.2.0",
      capabilities: ["commands", "ui", "overlays"],
    },
    create: () => ({
      activate: (context) => {
        const overlays = context.service("overlays");
        /** The ruler shown in each view; a view that closes takes its ruler with it. */
        const shown = new Map<string, LayerHandle>();

        const show = (view: ViewContext) => {
          // Placed in the middle of the view on its first paint.
          let pose: RulerPose | null = null;
          const poseIn = (frame: ViewportFrame) =>
            (pose ??= { center: { x: frame.width / 2, y: frame.height / 2 }, angleDeg: 0 });
          const handle = overlays.add(view, {
            paint: (frame) => rulerScene(poseIn(frame), frame),
            press: (point, frame) => {
              const current = poseIn(frame);
              const grab = hitRuler(current, frame, point);
              return grab ? pressRuler(current, grab, point, () => handle.invalidate()) : null;
            },
          });
          shown.set(view.id, handle);
          view.resources.add({ dispose: () => shown.delete(view.id) });
        };

        context.service("commands").register({
          id: "reference-ruler/toggle",
          label: "Show or hide the reference ruler",
          available: (view) => view !== null,
          run: (view) => {
            if (!view) return;
            const handle = shown.get(view.id);
            if (handle) {
              shown.delete(view.id);
              handle.dispose();
            } else show(view);
          },
        });
        context.service("ui").toolbar({
          id: "reference-ruler/button",
          label: "Reference ruler",
          icon: "ruler",
          action: { command: "reference-ruler/toggle" },
        });
      },
    }),
  };
}
