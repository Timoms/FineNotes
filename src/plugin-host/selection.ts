import { PluginHostError } from "../sdk/errors";
import type {
  Disposable,
  SelectionFinishJob,
  SelectionCollectJob,
  SelectionEditJob,
  SelectionTransformJob,
  SelectionCommitJob,
  SelectionCopyJob,
  SelectionPasteJob,
  SelectionGestureHandler,
  SelectionGestureJob,
  SelectionStartContext,
  SelectionTapJob,
  SelectionMode,
  SelectionMoveJob,
  SelectionService,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface SelectionPorts {
  registerGesture(
    view: ViewHandle,
    current: () => boolean,
    handler: SelectionGestureHandler,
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
      registerGesture: (view, handler) => {
        if (!session.isCurrent(view))
          throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
        const gesture = session.guard((job: SelectionGestureJob) => handler.gesture(job));
        const finish = session.guard((job: SelectionFinishJob) => handler.finish(job));
        const start = session.guard((context: SelectionStartContext) => handler.start(context));
        const move = session.guard((job: SelectionMoveJob) => handler.move(job));
        const tap = session.guard((job: SelectionTapJob) => handler.tap(job));
        const collect = session.guard((job: SelectionCollectJob) => handler.collect(job));
        const edit = session.guard((job: SelectionEditJob) => handler.edit(job));
        const transform = session.guard((job: SelectionTransformJob) => handler.transform(job));
        const commit = session.guard((job: SelectionCommitJob) => handler.commit(job));
        const copy = session.guard((job: SelectionCopyJob) => handler.copy(job));
        const paste = session.guard((job: SelectionPasteJob) => handler.paste(job));
        return view.resources.add(
          ports.registerGesture(view.id, () => session.isCurrent(view), {
            gesture: (job) => {
              if (session.isCurrent(view)) gesture(job);
            },
            finish: (job) => {
              if (session.isCurrent(view)) finish(job);
            },
            start: (context) => (session.isCurrent(view) ? (start(context) ?? null) : null),
            move: (job) => {
              if (session.isCurrent(view)) move(job);
            },
            tap: (job) => {
              if (session.isCurrent(view)) tap(job);
            },
            collect: (job) => {
              if (session.isCurrent(view)) collect(job);
            },
            edit: (job) => {
              if (session.isCurrent(view)) edit(job);
            },
            transform: (job) => {
              if (session.isCurrent(view)) transform(job);
            },
            commit: (job) => {
              if (session.isCurrent(view)) commit(job);
            },
            copy: (job) => (session.isCurrent(view) ? (copy(job) ?? false) : false),
            paste: (job) => (session.isCurrent(view) ? (paste(job) ?? false) : false),
          }),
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
