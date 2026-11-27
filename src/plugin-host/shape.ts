import { isShapeMode } from "../ink/shape-geometry";
import { isTableSize } from "../ink/table-geometry";
import { parseHexColor } from "../model/colors";
import { PluginHostError } from "../sdk/errors";
import type {
  Disposable,
  ShapeChange,
  ShapePresetJob,
  ShapeService,
  ShapeSnapshot,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface ShapePorts {
  registerPreset(
    view: ViewHandle,
    current: () => boolean,
    run: (job: ShapePresetJob) => void,
  ): Disposable;
  read(view: ViewHandle): ShapeSnapshot | null;
  change(view: ViewHandle, change: ShapeChange): void;
  pickColor(view: ViewHandle, done: (color: string | null) => void): void;
}

export function shapeProvider(ports: ShapePorts): (session: PluginSession) => ShapeService {
  return (session) => {
    const invalid = (message: string): never => {
      throw new PluginHostError("InvalidInput", session.pluginId, message);
    };
    const read = (view: ViewContext): ShapeSnapshot => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      const state = ports.read(view.id);
      if (!state)
        throw new PluginHostError("Unsupported", session.pluginId, "No shape tool in this view");
      return {
        ...state,
        style: {
          ...state.style,
          ...(state.style.heads ? { heads: { ...state.style.heads } } : {}),
        },
        tableSize: { ...state.tableSize },
        tableMax: { ...state.tableMax },
        extraColors: [...state.extraColors],
        recentColors: [...state.recentColors],
        notebookColors: [...state.notebookColors],
      };
    };
    const change = (view: ViewContext, input: ShapeChange): void => {
      read(view);
      if (!input || typeof input !== "object") return invalid("Invalid shape change");
      let next = input;
      switch (input.kind) {
        case "mode": {
          const value: unknown = input.value;
          if (!isShapeMode(value) || value === "auto") return invalid("Invalid shape mode");
          break;
        }
        case "color": {
          const color = typeof input.value === "string" ? parseHexColor(input.value) : null;
          if (!color || (input.remember !== undefined && typeof input.remember !== "boolean"))
            return invalid("Invalid shape color");
          next = { ...input, value: color };
          break;
        }
        case "style": {
          const style = input.value;
          if (!style || typeof style !== "object" || Array.isArray(style))
            return invalid("Invalid shape style");
          if (
            Object.keys(style).some((key) => !["fill", "dash", "round", "heads"].includes(key)) ||
            (style.fill !== undefined && style.fill !== "soft" && style.fill !== "solid") ||
            (style.dash !== undefined && style.dash !== "dash" && style.dash !== "dot") ||
            (style.round !== undefined && typeof style.round !== "boolean")
          )
            return invalid("Invalid shape style");
          if (
            style.heads !== undefined &&
            (!style.heads ||
              typeof style.heads !== "object" ||
              Array.isArray(style.heads) ||
              Object.keys(style.heads).some((key) => key !== "start" && key !== "end") ||
              (style.heads.start !== undefined &&
                style.heads.start !== "open" &&
                style.heads.start !== "filled") ||
              (style.heads.end !== undefined &&
                style.heads.end !== "open" &&
                style.heads.end !== "filled"))
          )
            return invalid("Invalid arrowheads");
          next = {
            ...input,
            value: { ...style, ...(style.heads ? { heads: { ...style.heads } } : {}) },
          };
          break;
        }
        case "table-size":
          if (!isTableSize(input.value)) return invalid("Invalid table size");
          next = { ...input, value: { ...input.value } };
          break;
        case "table-header":
          if (typeof input.value !== "boolean") return invalid("Invalid table header");
          break;
        default:
          return invalid("Invalid shape change");
      }
      ports.change(view.id, next);
    };
    return {
      registerPreset: (view, run) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(run);
        return view.resources.add(
          ports.registerPreset(
            view.id,
            () => session.isCurrent(view),
            (job) => {
              if (session.isCurrent(view)) guarded(job);
            },
          ),
        );
      },
      read,
      change,
      pickColorFromPage: (view) => {
        if (!read(view).canPickFromPage)
          throw new PluginHostError("Unsupported", session.pluginId, "No page color picker");
        ports.pickColor(
          view.id,
          session.guard((color) => {
            if (color && session.isCurrent(view))
              change(view, { kind: "color", value: color, remember: true });
          }),
        );
      },
    };
  };
}
