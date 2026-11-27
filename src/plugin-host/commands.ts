/**
 * Plugin commands, adapted onto Obsidian's command palette.
 *
 * A plugin command is registered with Obsidian under its namespaced id
 * (`changelog/show`), which no core command can collide with because core
 * ids contain no slash. A built-in feature that moved into a plugin keeps
 * its old Obsidian id, so users' hotkeys keep working — but only ids listed
 * in {@link RESERVED_COMMAND_ALIASES}, each for exactly one contribution.
 *
 * The palette asks "is it offered?" and "run it" through one checkCallback;
 * both receive the plugin's context for the active notebook view, if any.
 *
 * Pure: no DOM, no Obsidian. Obsidian is reached through {@link CommandPort}.
 */

import { PluginHostError } from "../sdk/errors";
import { checkContributionId } from "../sdk/ids";
import type {
  CommandService,
  CommandSpec,
  ContributionId,
  Disposable,
  ViewHandle,
} from "../sdk/types";
import type { PluginSession } from "./host";

/** Old Obsidian command id -> the only contribution allowed to keep it. */
export const RESERVED_COMMAND_ALIASES: Readonly<Record<string, ContributionId>> = {
  "recognize-handwriting": "cloud-ai/transcribe",
  "write-handwriting-practice": "handwriting/practice",
  "write-handwriting-symbol-practice": "handwriting/symbol-practice",
  "read-handwriting-on-device": "handwriting/read-page",
  "learn-handwriting": "handwriting/learn",
  "search-notebook": "search/open",
  "scan-document": "images/scan",
  "view-changelog": "changelog/show",
  "copy-page-link": "page-links/copy",
  "save-as-template": "page-templates/save-notebook",
  "save-page-as-template": "page-templates/save-page",
  "new-from-template": "page-templates/new-notebook",
  "template-gallery": "page-templates/gallery",
  "share-template": "page-templates/share",
};

/** The slice of Obsidian's plugin API the registry needs. */
export interface CommandPort {
  add(command: { id: string; name: string; checkCallback: (checking: boolean) => boolean }): void;
  remove(id: string): void;
}

interface RegisteredCommand {
  spec: CommandSpec;
  session: PluginSession;
}

export class CommandRegistry {
  private readonly commands = new Map<ContributionId, RegisteredCommand>();

  /**
   * @param port Obsidian's addCommand/removeCommand.
   * @param activeView The notebook view a palette command acts on, if any.
   */
  constructor(
    private readonly port: CommandPort,
    private readonly activeView: () => ViewHandle | null,
  ) {}

  /** The `commands` capability, for the plugin host. */
  readonly provider = (session: PluginSession): CommandService => ({
    register: (spec) => this.register(session, spec),
  });

  /** Whether a registered command is offered in `view` right now. */
  isAvailable(id: ContributionId, view: ViewHandle | null): boolean {
    const command = this.commands.get(id);
    if (!command) return false;
    const { spec, session } = command;
    if (!spec.available) return true;
    return session.guard(spec.available)(session.viewContext(view)) === true;
  }

  /** Run a registered command in `view`, if it is offered there. */
  execute(id: ContributionId, view: ViewHandle | null): void {
    if (!this.isAvailable(id, view)) return;
    const command = this.commands.get(id);
    if (!command) return;
    const { spec, session } = command;
    void session.guard(spec.run)(session.viewContext(view));
  }

  private register(session: PluginSession, spec: CommandSpec): Disposable {
    checkContributionId(session.pluginId, spec.id);
    if (!spec.label.trim()) {
      throw new PluginHostError(
        "InvalidInput",
        session.pluginId,
        `Command "${spec.id}" has no label`,
      );
    }
    const alias = spec.legacyObsidianId;
    if (alias !== undefined && RESERVED_COMMAND_ALIASES[alias] !== spec.id) {
      throw new PluginHostError(
        "PermissionDenied",
        session.pluginId,
        `"${alias}" is not reserved for "${spec.id}"`,
      );
    }
    this.checkFree(session, spec.id);
    const obsidianId = alias ?? spec.id;
    return session.contribute(() => {
      // Checked again: another registration may have been staged meanwhile.
      this.checkFree(session, spec.id);
      this.commands.set(spec.id, { spec, session });
      this.port.add({
        id: obsidianId,
        name: spec.label,
        checkCallback: (checking) => {
          const view = this.activeView();
          if (!this.isAvailable(spec.id, view)) return false;
          if (!checking) this.execute(spec.id, view);
          return true;
        },
      });
      return {
        dispose: () => {
          if (this.commands.get(spec.id)?.spec !== spec) return;
          this.commands.delete(spec.id);
          this.port.remove(obsidianId);
        },
      };
    });
  }

  private checkFree(session: PluginSession, id: ContributionId): void {
    if (this.commands.has(id)) {
      throw new PluginHostError(
        "DuplicateContribution",
        session.pluginId,
        `Command "${id}" is already registered`,
      );
    }
  }
}
