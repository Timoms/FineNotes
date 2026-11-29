import { checkContributionId } from "../sdk/ids";
import { PluginHostError } from "../sdk/errors";
import type {
  Disposable,
  EditingAction,
  EditingActionsContribution,
  EditingOperation,
  EditingState,
  Resources,
  ViewHandle,
} from "../sdk";
import type { SelectionAction } from "../view/selection-bar-model";
import type { PluginSession } from "./host";

/** Plugin-owned menus invoke only operations supplied by the target's host editor. */
export class EditingActionsRegistry {
  private readonly entries = new Map<
    EditingState["kind"],
    { session: PluginSession; item: EditingActionsContribution }
  >();

  private readonly listeners = new Set<() => void>();

  subscribe(listener: () => void): Disposable {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  register(session: PluginSession, item: EditingActionsContribution): Disposable {
    checkContributionId(session.pluginId, item.id);
    if (
      !["image", "selection", "shape-style", "graph", "table", "comment", "task", "link"].includes(
        item.kind,
      ) ||
      typeof item.actions !== "function"
    )
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid content menu");
    return session.contribute(() => {
      if (this.entries.has(item.kind))
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          "Content menu already owned",
        );
      const entry = { session, item };
      this.entries.set(item.kind, entry);
      this.changed();
      return {
        dispose: () => {
          if (this.entries.get(item.kind) === entry) {
            this.entries.delete(item.kind);
            this.changed();
          }
        },
      };
    });
  }

  actions(
    view: ViewHandle | null,
    state: EditingState,
    operations: Partial<Record<EditingOperation, (resources: Resources) => void>>,
    current: () => boolean,
  ): SelectionAction[] | null {
    const entry = this.entries.get(state.kind);
    const context = entry?.session.viewContext(view);
    if (!entry || !context) return null;
    const built = entry.session.guard(() => entry.item.actions(structuredClone(state)))();
    if (!Array.isArray(built)) return null;
    const actions: readonly EditingAction[] = built;
    const ids = new Set<string>();
    if (
      actions.length > 100 ||
      actions.some((action) => {
        if (
          !action ||
          typeof action.id !== "string" ||
          !action.id ||
          ids.has(action.id) ||
          ![action.icon, action.label, action.group].every(
            (text) => typeof text === "string" && text.length > 0 && text.length <= 200,
          ) ||
          !Object.prototype.hasOwnProperty.call(operations, action.operation)
        )
          return true;
        ids.add(action.id);
        return false;
      })
    )
      return null;
    return actions.map((action) => {
      const operation = operations[action.operation]!;
      const enabled = action.enabled !== false;
      return {
        ...action,
        submenu: action.submenu && { ...action.submenu },
        run: () => {
          if (
            !enabled ||
            this.entries.get(state.kind) !== entry ||
            !entry.session.isCurrent(context) ||
            !current()
          )
            return;
          operation(context.resources);
        },
      };
    });
  }
}
