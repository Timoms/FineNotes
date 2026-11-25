/** Draw checked SDK primitives in their own coordinate system. */
import type { PaintPrimitive } from "../sdk/types";

export function paintPluginPrimitives(
  ctx: CanvasRenderingContext2D,
  primitives: readonly PaintPrimitive[],
  fontFamily = "sans-serif",
): void {
  for (const primitive of primitives) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, primitive.opacity ?? 1));
    if (primitive.kind === "path") {
      ctx.beginPath();
      const [first, ...rest] = primitive.points;
      ctx.moveTo(first.x, first.y);
      for (const point of rest) ctx.lineTo(point.x, point.y);
      if (primitive.closed) ctx.closePath();
      if (primitive.fill) {
        ctx.fillStyle = primitive.fill;
        ctx.fill();
      }
      if (primitive.stroke) {
        ctx.strokeStyle = primitive.stroke;
        ctx.lineWidth = primitive.lineWidth ?? 1;
        ctx.stroke();
      }
    } else {
      ctx.translate(primitive.at.x, primitive.at.y);
      ctx.rotate(((primitive.rotationDeg ?? 0) * Math.PI) / 180);
      ctx.font = `${primitive.fontSize}px ${fontFamily}`;
      ctx.fillStyle = primitive.color;
      ctx.textAlign =
        primitive.align === "start" ? "left" : primitive.align === "end" ? "right" : "center";
      ctx.textBaseline = "middle";
      ctx.fillText(primitive.text, 0, 0);
    }
    ctx.restore();
  }
}
