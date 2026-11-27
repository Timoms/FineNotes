import { formatMm } from "../model/units";
import { PluginHostError } from "../sdk/errors";
import type {
  EraserFilter,
  EraserDabJob,
  EraserGestureJob,
  EraserMode,
  EraserService,
  EraserSnapshot,
  ViewContext,
  ViewHandle,
  Disposable,
} from "../sdk";
import type { PluginSession } from "./host";

export interface EraserPorts {
  registerDab(
    view: ViewHandle,
    current: () => boolean,
    run: (job: EraserDabJob) => boolean,
  ): Disposable;
  registerGesture(
    view: ViewHandle,
    current: () => boolean,
    run: (job: EraserGestureJob) => void,
  ): Disposable;
  read(view: ViewHandle): EraserSnapshot | null;
  setMode(view: ViewHandle, mode: EraserMode): void;
  setSize(view: ViewHandle, size: number): void;
  setFilter(view: ViewHandle, filter: EraserFilter): void;
}

export function eraserProvider(ports: EraserPorts): (session: PluginSession) => EraserService {
  return (session) => {
    const read = (view: ViewContext): EraserSnapshot => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      const state = ports.read(view.id);
      if (!state)
        throw new PluginHostError("Unsupported", session.pluginId, "No eraser in this view");
      return {
        ...state,
        quickSizes: [...state.quickSizes],
        presets: [...state.presets],
        stops: [...state.stops],
      };
    };
    return {
      registerDab: (view, run) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(run);
        return view.resources.add(
          ports.registerDab(
            view.id,
            () => session.isCurrent(view),
            (job) => session.isCurrent(view) && guarded(job) === true,
          ),
        );
      },
      registerGesture: (view, run) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const guarded = session.guard(run);
        return view.resources.add(
          ports.registerGesture(
            view.id,
            () => session.isCurrent(view),
            (job) => {
              if (session.isCurrent(view)) guarded(job);
            },
          ),
        );
      },
      read,
      setMode: (view, mode) => {
        read(view);
        if (!["standard", "stroke", "ruled"].includes(mode))
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid eraser mode");
        ports.setMode(view.id, mode);
      },
      setSize: (view, size) => {
        read(view);
        if (!Number.isFinite(size) || size <= 0)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid eraser size");
        ports.setSize(view.id, size);
      },
      setFilter: (view, filter) => {
        read(view);
        if (!["all", "highlighter", "pen"].includes(filter))
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid eraser filter");
        ports.setFilter(view.id, filter);
      },
      formatSize: (size) => {
        if (!Number.isFinite(size) || size <= 0)
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid eraser size");
        return formatMm(size);
      },
    };
  };
}
