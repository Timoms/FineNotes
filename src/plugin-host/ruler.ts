import { PluginHostError } from "../sdk/errors";
import type {
  Disposable,
  RulerService,
  RulerPointerHandler,
  RulerPointerContext,
  RulerMoveJob,
  RulerFinishJob,
  RulerTouchJob,
  RulerSettings,
  RulerSnapshot,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

export interface RulerPorts {
  registerPointer(
    view: ViewHandle,
    current: () => boolean,
    handler: RulerPointerHandler,
  ): Disposable;
  read(view: ViewHandle): RulerSnapshot | null;
  setVisible(view: ViewHandle, visible: boolean): void;
  configure(view: ViewHandle, settings: RulerSettings): void;
}

export function rulerProvider(ports: RulerPorts): (session: PluginSession) => RulerService {
  return (session) => {
    const shown = new Map<ViewHandle, Disposable>();
    const check = (view: ViewContext): void => {
      if (!session.isCurrent(view)) {
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      }
    };
    const read = (view: ViewContext): RulerSnapshot => {
      check(view);
      const snapshot = ports.read(view.id);
      if (!snapshot) {
        throw new PluginHostError("Unsupported", session.pluginId, "No ruler in this view");
      }
      return snapshot;
    };
    return {
      registerPointer: (view, handler) => {
        check(view);
        const toggle = session.guard(() => handler.toggle());
        const start = session.guard((context: RulerPointerContext) => handler.start(context));
        const move = session.guard((job: RulerMoveJob) => handler.move(job));
        const finish = session.guard((job: RulerFinishJob) => handler.finish(job));
        const touch = session.guard((job: RulerTouchJob) => handler.touch(job));
        return view.resources.add(
          ports.registerPointer(view.id, () => session.isCurrent(view), {
            toggle: () => {
              if (session.isCurrent(view)) toggle();
            },
            start: (context) => (session.isCurrent(view) ? (start(context) ?? "free") : "free"),
            move: (job) => {
              if (session.isCurrent(view)) move(job);
            },
            finish: (job) => {
              if (session.isCurrent(view)) finish(job);
            },
            touch: (job) => {
              if (session.isCurrent(view)) touch(job);
            },
          }),
        );
      },
      read: (view) => {
        const snapshot = read(view);
        return { visible: snapshot.visible, settings: { ...snapshot.settings } };
      },
      setVisible: (view, visible) => {
        const snapshot = read(view);
        if (typeof visible !== "boolean") {
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid ruler visibility");
        }
        const owned = shown.get(view.id);
        if (!visible && owned) {
          owned.dispose();
          return;
        }
        if (snapshot.visible === visible) return;
        ports.setVisible(view.id, visible);
        if (visible && !owned) {
          const handle = session.viewResources(view).add({
            dispose: () => {
              shown.delete(view.id);
              ports.setVisible(view.id, false);
            },
          });
          shown.set(view.id, handle);
        }
      },
      configure: (view, settings) => {
        read(view);
        if (
          !settings ||
          !["ruler", "triangle", "protractor"].includes(settings.kind) ||
          !["clear", "light", "dark", "school"].includes(settings.theme) ||
          !["cm", "inch"].includes(settings.unit) ||
          !["off", 5, 15, 30, 45].includes(settings.degreeSnap) ||
          !Number.isFinite(settings.scale) ||
          settings.scale < 0.5 ||
          settings.scale > 4
        ) {
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid ruler settings");
        }
        ports.configure(view.id, { ...settings });
      },
    };
  };
}
