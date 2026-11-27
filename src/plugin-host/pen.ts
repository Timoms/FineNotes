import { parseHexColor } from "../model/colors";
import {
  isPenWidth,
  MAX_SAVED_PENS,
  SAVED_PEN_TYPES,
  savedPenLabel,
  savedPenOf,
} from "../model/saved-pens";
import { formatMm } from "../model/units";
import { PluginHostError } from "../sdk/errors";
import type {
  Disposable,
  PenGestureContext,
  PenStartJob,
  PenChange,
  PenGestureSettings,
  PenService,
  PenSnapshot,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface PenPorts {
  registerStart(
    view: ViewHandle,
    current: () => boolean,
    run: (job: PenStartJob) => void,
  ): Disposable;
  registerGesturePolicy(
    view: ViewHandle,
    current: () => boolean,
    decide: (context: PenGestureContext) => boolean,
  ): Disposable;
  read(view: ViewHandle): PenSnapshot | null;
  change(view: ViewHandle, change: PenChange): void;
}

export function penProvider(ports: PenPorts): (session: PluginSession) => PenService {
  return (session) => {
    const invalid = (message: string): never => {
      throw new PluginHostError("InvalidInput", session.pluginId, message);
    };
    const unsupported = (message: string): never => {
      throw new PluginHostError("Unsupported", session.pluginId, message);
    };
    const read = (view: ViewContext): PenSnapshot => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      const state = ports.read(view.id);
      if (!state) return unsupported("No pen in this view");
      return {
        ...state,
        pen: { ...state.pen },
        typeColors: { ...state.typeColors },
        swatches: state.swatches.map((swatch) => ({ ...swatch })),
        quickWidths: [...state.quickWidths],
        widthPresets: [...state.widthPresets],
        widthStops: [...state.widthStops],
        gestures: { ...state.gestures },
        savedPens: state.savedPens.map((pen) => ({ ...pen })),
        savedMatches: [...state.savedMatches],
      };
    };
    return {
      registerStart: (view, run) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(run);
        return view.resources.add(
          ports.registerStart(
            view.id,
            () => session.isCurrent(view),
            (job) => {
              if (session.isCurrent(view)) guarded(job);
            },
          ),
        );
      },
      registerGesturePolicy: (view, decide) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(decide);
        return view.resources.add(
          ports.registerGesturePolicy(
            view.id,
            () => session.isCurrent(view),
            (context) => session.isCurrent(view) && guarded(context) === true,
          ),
        );
      },
      read,
      change: (view, change) => {
        const state = read(view);
        if (!change || typeof change !== "object") return invalid("Invalid pen change");
        let next = change;
        switch (change.kind) {
          case "select-main":
            break;
          case "type":
            if (!SAVED_PEN_TYPES.includes(change.value)) return invalid("Invalid pen type");
            if (state.practice && change.value === "highlighter")
              return unsupported("The highlighter is unavailable in practice");
            break;
          case "color":
            if (typeof change.value !== "string") return invalid("Invalid pen color");
            {
              const color = parseHexColor(change.value);
              if (!color) return invalid("Invalid pen color");
              next = { ...change, value: color };
            }
            break;
          case "width":
            if (!isPenWidth(change.value)) return invalid("Invalid pen width");
            break;
          case "auto-shape":
            if (typeof change.value !== "boolean") return invalid("Invalid auto-shape setting");
            if (state.practice) return unsupported("Auto-shape is unavailable in practice");
            break;
          case "color-pin":
            if (
              !Number.isInteger(change.slot) ||
              change.slot < 0 ||
              change.slot >= 8 ||
              (change.value !== null &&
                (typeof change.value !== "string" || !parseHexColor(change.value)))
            )
              return invalid("Invalid color pin");
            if (!state.canPin) return unsupported("Pinning colors is unavailable");
            next = {
              ...change,
              value: change.value === null ? null : parseHexColor(change.value),
            };
            break;
          case "stabilization":
            if (!Number.isFinite(change.value) || change.value < 0 || change.value > 100)
              return invalid("Invalid stabilization");
            if (!state.canStabilize) return unsupported("Pen stabilization is unavailable");
            break;
          case "gestures": {
            if (!change.value || typeof change.value !== "object" || Array.isArray(change.value))
              return invalid("Invalid pen gestures");
            const keys: readonly (keyof PenGestureSettings)[] = [
              "scribbleErase",
              "scribbleErasesAll",
              "circleLasso",
              "straightenLines",
              "rotateStrokesToDegree",
              "rotationDegrees",
            ];
            for (const [key, value] of Object.entries(change.value)) {
              if (!keys.some((allowed) => allowed === key)) return invalid("Invalid pen gesture");
              if (key === "rotationDegrees") {
                if (
                  typeof value !== "number" ||
                  !Number.isInteger(value) ||
                  value < 1 ||
                  value > 90
                )
                  return invalid("Invalid rotation interval");
              } else if (typeof value !== "boolean") return invalid("Invalid pen gesture");
            }
            if (state.practice) return unsupported("Pen gestures are unavailable in practice");
            break;
          }
          case "save-current":
            if (state.practice || !state.canSave || state.savedPens.length >= MAX_SAVED_PENS)
              return unsupported("This pen cannot be saved");
            break;
          case "select-saved":
            if (!Number.isInteger(change.index) || !state.savedPens[change.index])
              return invalid("Invalid saved pen");
            if (state.practice && state.savedPens[change.index].type === "highlighter")
              return unsupported("The highlighter is unavailable in practice");
            break;
          case "edit-saved":
            if (state.practice || !state.canEditSaved)
              return unsupported("Editing saved pens is unavailable");
            break;
          default:
            return invalid("Invalid pen change");
        }
        if (!state.mainSelected && change.kind !== "select-main" && change.kind !== "select-saved")
          return unsupported("The main pen is not selected");
        ports.change(view.id, next);
      },
      formatWidth: (width) => {
        if (!isPenWidth(width)) return invalid("Invalid pen width");
        return formatMm(width);
      },
      formatPreset: (preset) => {
        const pen = savedPenOf(preset);
        if (!pen) return invalid("Invalid pen preset");
        return savedPenLabel(pen);
      },
    };
  };
}
