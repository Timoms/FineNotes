/**
 * The `ui` capability: toolbar items, host dialogs and notices.
 *
 * Plugins describe what they want; the host draws it with FineNotes' own
 * components. The toolbar reads {@link ToolbarRegistry} for the plugin items
 * it can place; dialogs and notices go through ports that the Obsidian side
 * implements (src/ui/plugin-dialog.ts).
 *
 * Pure: no DOM, no Obsidian.
 */

import { PluginHostError } from "../sdk/errors";
import { checkContributionId } from "../sdk/ids";
import type {
  Control,
  ContributionId,
  Disposable,
  ToolbarContribution,
  UiService,
  ViewHandle,
} from "../sdk/types";
import type { CommandRegistry } from "./commands";
import type { PluginSession } from "./host";
import type { ToolPorts, ToolRegistry } from "./tools";

/** A plugin toolbar item, as the toolbar sees it. */
export interface PluginToolbarItem {
  readonly id: ContributionId;
  readonly label: string;
  readonly icon: string;
  /** Run the item's action in the notebook view it was tapped in. */
  readonly run: (view: ViewHandle | null) => void;
  /** For a tool's item: whether the tool is in hand in `view`. */
  readonly isActive?: (view: ViewHandle | null) => boolean;
}

/** The plugin toolbar items, in registration order, and who wants to know when they change. */
export class ToolbarRegistry {
  private readonly entries = new Map<ContributionId, PluginToolbarItem>();
  private readonly listeners = new Set<() => void>();

  items(): readonly PluginToolbarItem[] {
    return [...this.entries.values()];
  }

  get(id: string): PluginToolbarItem | undefined {
    return this.entries.get(id);
  }

  /** Call `listener` after every change. Returns what stops it. */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  has(id: ContributionId): boolean {
    return this.entries.has(id);
  }

  /** Add an item; the returned function removes it. */
  add(item: PluginToolbarItem): () => void {
    this.entries.set(item.id, item);
    this.changed();
    return () => {
      if (this.entries.get(item.id) !== item) return;
      this.entries.delete(item.id);
      this.changed();
    };
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }
}

/** Invokes a plugin callback safely; see {@link PluginSession.guard}. */
export type GuardedCall = <Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
) => (...args: Args) => Result | undefined;

/** Draws host dialogs. The returned handle closes the dialog. */
export interface DialogPort {
  open(dialog: {
    title: string;
    controls: readonly Control[];
    /** Wraps every plugin callback the dialog calls. */
    guard: GuardedCall;
    /** The user (or anything else) closed it. */
    closed: () => void;
  }): Disposable;
}

export interface UiPorts {
  toolbar: ToolbarRegistry;
  commands: CommandRegistry;
  dialogs: DialogPort;
  notice: (message: string) => void;
  /** For toolbar items that pick a drawing tool; without it they are refused. */
  tools?: ToolRegistry;
  /** Host presentation shared by plugin toolbar menus and tool options. */
  openOptions?: ToolPorts["openOptions"];
}

/** The `ui` capability provider, for the plugin host. */
export function uiProvider(ports: UiPorts): (session: PluginSession) => UiService {
  return (session) => ({
    toolbar: (item) => addToolbarItem(ports, session, item),
    openDialog: (view, title, controls) => {
      if (view && !session.isCurrent(view)) {
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      }
      checkControls(session, controls);
      const owner = view?.resources ?? session.resources;
      let handle: Disposable | null = null;
      const dialog = ports.dialogs.open({
        title,
        controls,
        guard: session.guard,
        // Closed by the user: stop owning it.
        closed: () => handle?.dispose(),
      });
      handle = owner.add(dialog);
      return handle;
    },
    notice: (message) => ports.notice(message),
  });
}

function addToolbarItem(
  ports: UiPorts,
  session: PluginSession,
  item: ToolbarContribution,
): Disposable {
  checkContributionId(session.pluginId, item.id);
  // A plugin's toolbar item runs one of its own commands or tools, never another plugin's.
  const action = item.action;
  if ("command" in action) checkContributionId(session.pluginId, action.command);
  if ("tool" in action) checkContributionId(session.pluginId, action.tool);
  const tools = ports.tools;
  const openOptions = ports.openOptions;
  if ("tool" in action && !tools) {
    throw new PluginHostError(
      "Unsupported",
      session.pluginId,
      "This FineNotes has no plugin tools",
    );
  }
  if ("menu" in action && !openOptions) {
    throw new PluginHostError(
      "Unsupported",
      session.pluginId,
      "This FineNotes has no plugin toolbar menus",
    );
  }
  if (!item.label.trim()) {
    throw new PluginHostError("InvalidInput", session.pluginId, `"${item.id}" has no label`);
  }
  const taken = () => {
    if (ports.toolbar.has(item.id)) {
      throw new PluginHostError(
        "DuplicateContribution",
        session.pluginId,
        `Toolbar item "${item.id}" is already registered`,
      );
    }
  };
  taken();
  return session.contribute(() => {
    taken();
    const remove = ports.toolbar.add({
      id: item.id,
      label: item.label,
      icon: item.icon,
      run: (view) => {
        if ("command" in action) ports.commands.execute(action.command, view);
        else if ("tool" in action) tools?.tap(action.tool, view, item.id);
        else {
          session.guard(() => {
            if (!openOptions) {
              throw new PluginHostError(
                "Unsupported",
                session.pluginId,
                "This FineNotes has no plugin toolbar menus",
              );
            }
            const context = session.viewContext(view);
            if (!context) return;
            const controls = action.menu(context);
            checkControls(session, controls);
            let handle: Disposable | null = null;
            const menu = openOptions({
              view: context.id,
              anchor: item.id,
              title: item.label,
              controls,
              guard: session.guard,
              closed: () => handle?.dispose(),
            });
            handle = context.resources.add(menu);
          })();
        }
      },
      isActive:
        "tool" in action ? (view) => tools?.isInHand(action.tool, view) ?? false : undefined,
    });
    return { dispose: remove };
  });
}

/** Reject controls the host cannot draw sensibly. */
export function checkControls(session: PluginSession, controls: readonly Control[]): void {
  for (const control of controls) {
    if (control.kind === "number") {
      const { min, max, step } = control;
      if (![min, max, step].every(Number.isFinite) || min > max || step <= 0) {
        throw new PluginHostError(
          "InvalidInput",
          session.pluginId,
          `Number control "${control.id}" needs finite min <= max and a positive step`,
        );
      }
    }
    if (control.kind === "group") checkControls(session, control.children);
  }
}
