import { Notice } from "obsidian";
import html2canvas from "html2canvas-pro";
import { nextClipboardStamp } from "../model/clipboard";

interface NativeImage {
  toDataURL(): string;
}

interface CurrentWindow {
  webContents: { capturePage(): Promise<NativeImage> };
}

export interface ClipBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Screenshot {
  image: CanvasImageSource;
  width: number;
  height: number;
  release(): void;
}

export interface StoredSmartClip {
  blob: Blob;
  updatedAt: number;
}

let storedClip: StoredSmartClip | null = null;

/** The app-wide FineNotes image clipboard, shared by every notebook view. */
export function storedSmartClip(): StoredSmartClip | null {
  return storedClip;
}

export function storeSmartClip(blob: Blob): void {
  storedClip = { blob, updatedAt: nextClipboardStamp() };
}

export function clearStoredSmartClip(): void {
  storedClip = null;
}

/** The positive rectangle between two pointer positions, or no usable clip. */
export function clipBounds(
  start: { x: number; y: number },
  end: { x: number; y: number },
): ClipBounds | null {
  const width = Math.abs(end.x - start.x);
  const height = Math.abs(end.y - start.y);
  return width >= 2 && height >= 2
    ? { left: Math.min(start.x, end.x), top: Math.min(start.y, end.y), width, height }
    : null;
}

/** Select part of the current Obsidian window and keep it for FineNotes Paste. */
export async function startAppSmartClip(): Promise<void> {
  const overlay = document.body.createDiv({ cls: "finenotes-x-app-clip is-loading" });
  overlay.tabIndex = -1;
  overlay.setAttribute("aria-label", "Preparing Smart Clip; press Escape to cancel");
  overlay.setAttribute("aria-busy", "true");
  const spinner = overlay.createDiv({ cls: "finenotes-x-app-clip-spinner" });
  overlay.focus();
  let cancelled = false;
  overlay.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    cancelled = true;
    overlay.remove();
  });

  let screenshot: Screenshot;
  try {
    screenshot = await captureScreenshot(overlay);
  } catch {
    overlay.remove();
    new Notice("FolioWorks: Obsidian could not capture this window.");
    return;
  }
  if (cancelled) {
    screenshot.release();
    return;
  }

  spinner.remove();
  overlay.removeClass("is-loading");
  overlay.setAttribute(
    "aria-label",
    "Drag a rectangle to copy a screenshot; press Escape to cancel",
  );
  overlay.removeAttribute("aria-busy");
  const selection = overlay.createDiv({ cls: "finenotes-x-app-clip-selection" });
  new Notice("FolioWorks: drag a rectangle anywhere in Obsidian to copy it.");

  let start: { x: number; y: number } | null = null;
  const point = (event: PointerEvent) => ({
    x: Math.max(0, Math.min(window.innerWidth, event.clientX)),
    y: Math.max(0, Math.min(window.innerHeight, event.clientY)),
  });
  const show = (bounds: ClipBounds): void => {
    selection.style.left = `${bounds.left}px`;
    selection.style.top = `${bounds.top}px`;
    selection.style.width = `${bounds.width}px`;
    selection.style.height = `${bounds.height}px`;
  };
  const close = (): void => {
    overlay.remove();
    screenshot.release();
  };

  overlay.addEventListener("pointerdown", (event) => {
    if (event.button !== 0) return;
    start = point(event);
    selection.addClass("is-drawing");
    show({ left: start.x, top: start.y, width: 0, height: 0 });
    overlay.setPointerCapture(event.pointerId);
  });
  overlay.addEventListener("pointermove", (event) => {
    const bounds = start ? clipBounds(start, point(event)) : null;
    if (bounds) show(bounds);
  });
  overlay.addEventListener("pointerup", (event) => {
    if (!start) return;
    const bounds = clipBounds(start, point(event));
    start = null;
    if (!bounds) return;
    overlay.remove();
    void copyClip(screenshot, bounds)
      .catch(() => new Notice("FolioWorks: the clip could not be encoded."))
      .finally(() => screenshot.release());
  });
  overlay.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
}

async function captureScreenshot(overlay: HTMLElement): Promise<Screenshot> {
  const currentWindow = electronWindow();
  if (currentWindow) {
    overlay.addClass("is-capture-hidden");
    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    const native = await currentWindow.webContents.capturePage();
    overlay.removeClass("is-capture-hidden");
    const image = await loadImage(native.toDataURL());
    return {
      image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => (image.src = ""),
    };
  }

  const canvas = await html2canvas(document.body, {
    backgroundColor: null,
    height: window.innerHeight,
    ignoreElements: (element) => element === overlay,
    logging: false,
    scale: window.devicePixelRatio,
    scrollX: -window.scrollX,
    scrollY: -window.scrollY,
    useCORS: true,
    width: window.innerWidth,
    windowHeight: window.innerHeight,
    windowWidth: window.innerWidth,
  });
  return {
    image: canvas,
    width: canvas.width,
    height: canvas.height,
    release: () => {
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

function electronWindow(): CurrentWindow | null {
  try {
    const runtimeRequire = (window as Window & { require?: (id: string) => unknown }).require;
    if (!runtimeRequire) return null;
    const electron = runtimeRequire("electron") as {
      remote?: { getCurrentWindow(): CurrentWindow };
    };
    const remote =
      electron.remote ??
      (runtimeRequire("@electron/remote") as { getCurrentWindow(): CurrentWindow });
    return remote.getCurrentWindow();
  } catch {
    return null;
  }
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("The window screenshot could not be decoded"));
    image.src = src;
  });
}

async function copyClip(screenshot: Screenshot, bounds: ClipBounds): Promise<void> {
  const scaleX = screenshot.width / window.innerWidth;
  const scaleY = screenshot.height / window.innerHeight;
  const canvas = createEl("canvas");
  canvas.width = Math.max(1, Math.round(bounds.width * scaleX));
  canvas.height = Math.max(1, Math.round(bounds.height * scaleY));
  canvas
    .getContext("2d")
    ?.drawImage(
      screenshot.image,
      Math.round(bounds.left * scaleX),
      Math.round(bounds.top * scaleY),
      canvas.width,
      canvas.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  const png = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("PNG encoding failed"))),
      "image/png",
    ),
  );
  storeSmartClip(png);
  new Notice("Smart Clip ready. Use Paste in FolioWorks to place it.");
}
