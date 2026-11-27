import { PluginHostError } from "../sdk/errors";
import type {
  Disposable,
  SelectionGestureJob,
  SelectionMode,
  SelectionService,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface SelectionPorts {
  registerGesture(
    view: ViewHandle,
    current: () => boolean,
    run: (job: SelectionGestureJob) => void,
  ): Disposable;
  read(view: ViewHandle): SelectionMode | null;
  setMode(view: ViewHandle, mode: SelectionMode): void;
}

export function selectionProvider(
  ports: SelectionPorts,
): (session: PluginSession) => SelectionService {
  return (session) => {
    const read = (view: ViewContext): SelectionMode => {
      if (!session.isCurrent(view)) {
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      }
      const state = ports.read(view.id);
      if (!state)
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "No selection tool in this view",
        );
      return state;
    };
    return {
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
      mode: (view) => read(view),
      setMode: (view, mode) => {
        read(view);
        if (!["freehand", "rect", "lines", "single"].includes(mode))
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid selection mode");
        ports.setMode(view.id, mode);
      },
    };
  };
}
