import type { ImageElement, Stroke } from "./document";
import { rotationOf, toImageLocal } from "../canvas/image-geometry";

/** Canonical paper space. Placed notes scale this square as one paper-within-paper object. */
export const STICKY_NOTE_SIZE = 180;

/** The topmost writable sticky whose physical paper contains `point`. */
export function stickyAt(
  images: readonly ImageElement[],
  point: { x: number; y: number },
): ImageElement | null {
  for (const type of ["index-tab", "other"] as const) {
    for (let i = images.length - 1; i >= 0; i--) {
      const image = images[i];
      if ((image.sticky?.type === "index-tab") !== (type === "index-tab")) continue;
      if (!image.sticky || image.locked === true || !(image.w > 0) || !(image.h > 0)) continue;
      const local = toImageLocal(image, point);
      if (Math.abs(local.x) <= image.w / 2 && Math.abs(local.y) <= image.h / 2) return image;
    }
  }
  return null;
}

/** Page-space ink -> the note's fixed paper space, including recorded Pencil samples. */
export function strokeOnSticky(image: ImageElement, stroke: Stroke): Stroke {
  const map = (values: readonly number[], stride: number): number[] => {
    const out = [...values];
    for (let i = 0; i + 1 < out.length; i += stride) {
      const local = toImageLocal(image, { x: out[i], y: out[i + 1] });
      out[i] = (local.x / image.w + 0.5) * STICKY_NOTE_SIZE;
      out[i + 1] = (local.y / image.h + 0.5) * STICKY_NOTE_SIZE;
    }
    return out;
  };
  const localScale = STICKY_NOTE_SIZE / Math.sqrt(image.w * image.h);
  return {
    ...stroke,
    size: stroke.size * localScale,
    pts: map(stroke.pts, 3),
    ...(stroke.samples ? { samples: map(stroke.samples, 4) } : {}),
  };
}

/** Kept here to document that paper transforms use the same rotation contract as images. */
export function stickyRotation(image: ImageElement): number {
  return rotationOf(image);
}
