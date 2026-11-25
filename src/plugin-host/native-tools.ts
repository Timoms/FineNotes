import { PluginHostError } from "../sdk/errors";
import type { NativeTool, NativeToolService, ViewContext, ViewHandle } from "../sdk";
import type { PluginSession } from "./host";

export interface NativeToolPorts {
  active(view: ViewHandle, tool: NativeTool): boolean | null;
  select(view: ViewHandle, tool: NativeTool): void;
  release(view: ViewHandle, tool: NativeTool): void;
}

/** The host owns the gestures; plugins own the tools' contributions and lifetimes. */
export function nativeToolProvider(
  ports: NativeToolPorts,
): (session: PluginSession) => NativeToolService {
  const owners = new Map<ViewHandle, Map<NativeTool, string>>();
  return (session) => {
    const owned = new Map<ViewHandle, Set<NativeTool>>();
    const active = (view: ViewContext, tool: NativeTool): boolean => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      if (
        tool !== "pen" &&
        tool !== "select" &&
        tool !== "laser" &&
        tool !== "eraser" &&
        tool !== "shape" &&
        tool !== "text"
      )
        throw new PluginHostError("InvalidInput", session.pluginId, "Unknown native tool");
      const current = ports.active(view.id, tool);
      if (current === null)
        throw new PluginHostError("Unsupported", session.pluginId, "No tools in this view");
      return current;
    };
    return {
      active,
      select: (view, tool) => {
        active(view, tool);
        ports.select(view.id, tool);
      },
      own: (view, tool) => {
        active(view, tool);
        if (owned.get(view.id)?.has(tool)) return;
        const viewOwners = owners.get(view.id) ?? new Map<NativeTool, string>();
        if (viewOwners.has(tool))
          throw new PluginHostError(
            "DuplicateContribution",
            session.pluginId,
            `The "${tool}" tool already has an owner in this view`,
          );
        const resources = session.viewResources(view);
        owners.set(view.id, viewOwners);
        viewOwners.set(tool, session.pluginId);
        const viewTools = owned.get(view.id) ?? new Set<NativeTool>();
        owned.set(view.id, viewTools);
        viewTools.add(tool);
        let registered = false;
        resources.add({
          dispose: () => {
            viewTools.delete(tool);
            if (!viewTools.size) owned.delete(view.id);
            viewOwners.delete(tool);
            if (!viewOwners.size) owners.delete(view.id);
            if (registered && ports.active(view.id, tool) === true) ports.release(view.id, tool);
          },
        });
        registered = true;
      },
    };
  };
}
