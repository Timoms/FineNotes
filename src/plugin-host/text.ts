import { TEXT_ALIGNS, TEXT_FONTS } from "../model/document";
import {
  MAX_LINE_HEIGHT,
  MAX_TEXT_SIZE,
  MIN_LINE_HEIGHT,
  MIN_TEXT_SIZE,
  isBorderWidth,
  isCornerRadius,
  isHexColor,
  isTextPadding,
} from "../model/text-style";
import { PluginHostError } from "../sdk/errors";
import type {
  Disposable,
  TextChange,
  TextService,
  TextSnapshot,
  TextStylePatch,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface TextPorts {
  read(view: ViewHandle): TextSnapshot | null;
  change(view: ViewHandle, change: TextChange): void;
  previewSize(view: ViewHandle, size: number | null): void;
  pickColor(view: ViewHandle, done: (color: string | null) => void): void;
}

function validPatch(patch: TextStylePatch): boolean {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return false;
  const keys = [
    "color",
    "fontSize",
    "font",
    "bold",
    "italic",
    "underline",
    "strike",
    "align",
    "lineHeight",
    "fill",
    "borderWidth",
    "borderColor",
    "radius",
    "padding",
    "caps",
  ];
  if (Object.keys(patch).some((key) => !keys.includes(key))) return false;
  if (patch.color !== undefined && !isHexColor(patch.color)) return false;
  if (patch.borderColor !== undefined && !isHexColor(patch.borderColor)) return false;
  if (patch.fill !== undefined && patch.fill !== null && !isHexColor(patch.fill)) return false;
  if (
    patch.fontSize !== undefined &&
    (!Number.isFinite(patch.fontSize) ||
      patch.fontSize < MIN_TEXT_SIZE ||
      patch.fontSize > MAX_TEXT_SIZE)
  )
    return false;
  if (patch.font !== undefined && !TEXT_FONTS.includes(patch.font)) return false;
  if (patch.align !== undefined && !TEXT_ALIGNS.includes(patch.align)) return false;
  if (
    patch.lineHeight !== undefined &&
    (!Number.isFinite(patch.lineHeight) ||
      patch.lineHeight < MIN_LINE_HEIGHT ||
      patch.lineHeight > MAX_LINE_HEIGHT)
  )
    return false;
  if (
    patch.borderWidth !== undefined &&
    patch.borderWidth !== null &&
    !isBorderWidth(patch.borderWidth)
  )
    return false;
  if (patch.radius !== undefined && patch.radius !== null && !isCornerRadius(patch.radius))
    return false;
  if (
    patch.padding !== undefined &&
    patch.padding !== null &&
    patch.padding !== 0 &&
    !isTextPadding(patch.padding)
  )
    return false;
  return (["bold", "italic", "underline", "strike", "caps"] as const).every(
    (key) => patch[key] === undefined || typeof patch[key] === "boolean",
  );
}

export function textProvider(ports: TextPorts): (session: PluginSession) => TextService {
  return (session) => {
    const previews = new Map<ViewHandle, Disposable>();
    const invalid = (message: string): never => {
      throw new PluginHostError("InvalidInput", session.pluginId, message);
    };
    const read = (view: ViewContext): TextSnapshot => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      const state = ports.read(view.id);
      if (!state)
        throw new PluginHostError("Unsupported", session.pluginId, "No text tool in this view");
      return {
        ...state,
        style: {
          ...state.style,
          ...(state.style.border ? { border: { ...state.style.border } } : {}),
        },
        presets: state.presets.map((preset) => ({
          ...preset,
          patch: { ...preset.patch },
          sample: { ...preset.sample },
        })),
        fonts: state.fonts.map((font) => ({ ...font })),
        sizes: [...state.sizes],
        sizeRange: { ...state.sizeRange },
        lineHeights: [...state.lineHeights],
        fills: [...state.fills],
        borderWidths: [...state.borderWidths],
        corners: state.corners.map((corner) => ({ ...corner })),
        paddings: state.paddings.map((padding) => ({ ...padding })),
        extraColors: [...state.extraColors],
        recentColors: [...state.recentColors],
        notebookColors: [...state.notebookColors],
      };
    };
    const change = (view: ViewContext, input: TextChange): void => {
      const state = read(view);
      if (!input || typeof input !== "object") return invalid("Invalid text change");
      switch (input.kind) {
        case "style":
          if (!validPatch(input.patch)) return invalid("Invalid text style");
          if (input.rememberColor !== undefined && !isHexColor(input.rememberColor))
            return invalid("Invalid recent color");
          ports.change(view.id, { ...input, patch: { ...input.patch } });
          return;
        case "pinned":
          if (typeof input.value !== "boolean") return invalid("Invalid text pin");
          break;
        case "list":
          if (!["bullet", "number", "task"].includes(input.value)) return invalid("Invalid list");
          if (!state.target)
            throw new PluginHostError("Unsupported", session.pluginId, "No text box is selected");
          break;
        case "delete":
          if (!state.target)
            throw new PluginHostError("Unsupported", session.pluginId, "No text box is selected");
          break;
        default:
          return invalid("Invalid text change");
      }
      ports.change(view.id, input);
    };
    return {
      read,
      change,
      previewSize: (view, size) => {
        read(view);
        if (
          size !== null &&
          (!Number.isFinite(size) || size < MIN_TEXT_SIZE || size > MAX_TEXT_SIZE)
        )
          return invalid("Invalid text size");
        if (size === null) {
          const preview = previews.get(view.id);
          if (preview) preview.dispose();
          else ports.previewSize(view.id, null);
          return;
        }
        if (!previews.has(view.id)) {
          const handle = view.resources.add({
            dispose: () => {
              previews.delete(view.id);
              ports.previewSize(view.id, null);
            },
          });
          previews.set(view.id, handle);
        }
        ports.previewSize(view.id, size);
      },
      pickColorFromPage: (view, target) => {
        if (!["color", "fill", "borderColor"].includes(target))
          return invalid("Invalid text color target");
        if (!read(view).canPickFromPage)
          throw new PluginHostError("Unsupported", session.pluginId, "No page color picker");
        ports.pickColor(
          view.id,
          session.guard((color) => {
            if (color && session.isCurrent(view))
              change(view, {
                kind: "style",
                patch: { [target]: color },
                rememberColor: color,
              });
          }),
        );
      },
    };
  };
}
