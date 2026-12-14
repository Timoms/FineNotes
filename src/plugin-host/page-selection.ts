import { PluginHostError } from "../sdk/errors";
import { checkContributionId } from "../sdk/ids";
import type {
  Disposable,
  PageSelectionActionContribution,
  PageMoveContribution,
  ViewContext,
  PageSelectionSlot,
  PageSnapshot,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

const SLOTS: readonly PageSelectionSlot[] = [
  "move-start",
  "move-end",
  "move-to",
  "duplicate",
  "bookmark",
  "delete",
];

/** Resolves selected pages at invocation, then revokes handlers with their plugin. */
export class PageSelectionRegistry {
  private readonly entries = new Map<
    PageSelectionSlot | "move-gap",
    {
      session: PluginSession;
      run: (view: ViewContext, pages: readonly PageSnapshot[], gap: number) => void | Promise<void>;
    }
  >();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly pageAt: (
      view: ViewHandle,
      epoch: number,
      index: number,
    ) => PageSnapshot | null,
    private readonly notice: (message: string) => void,
  ) {}

  register(session: PluginSession, item: PageSelectionActionContribution): Disposable {
    if (!SLOTS.includes(item.slot) || typeof item.run !== "function")
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page selection action");
    return this.registerAction(session, item.slot, item.id, (view, pages) => item.run(view, pages));
  }

  registerMove(session: PluginSession, item: PageMoveContribution): Disposable {
    return this.registerAction(session, "move-gap", item.id, (view, pages, gap) =>
      item.run(view, pages, gap),
    );
  }

  private registerAction(
    session: PluginSession,
    slot: PageSelectionSlot | "move-gap",
    id: string,
    run: (view: ViewContext, pages: readonly PageSnapshot[], gap: number) => void | Promise<void>,
  ): Disposable {
    checkContributionId(session.pluginId, id);
    if (typeof run !== "function")
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page move action");
    const check = (): void => {
      if (this.entries.has(slot))
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          `Selection action ${slot} is already owned`,
        );
    };
    check();
    return session.contribute(() => {
      check();
      const entry = { session, run };
      this.entries.set(slot, entry);
      this.changed();
      return {
        dispose: () => {
          if (this.entries.get(slot) === entry) {
            this.entries.delete(slot);
            this.changed();
          }
        },
      };
    });
  }

  has(slot: PageSelectionSlot | "move-gap"): boolean {
    return this.entries.has(slot);
  }

  run(
    slot: PageSelectionSlot | "move-gap",
    view: ViewHandle | null,
    indexes: readonly number[],
    gap = 0,
  ): boolean {
    const entry = this.entries.get(slot);
    if (!entry) return false;
    const context = entry.session.viewContext(view);
    if (!context || indexes.length === 0 || new Set(indexes).size !== indexes.length) {
      this.notice("FolioWorks: the selected pages are no longer available.");
      return true;
    }
    const pages = indexes.map((index) => this.pageAt(context.id, context.documentEpoch, index));
    if (pages.some((page) => !page)) {
      this.notice("FolioWorks: the selected pages have changed.");
      return true;
    }
    void entry.session.guard(() => entry.run(context, pages as PageSnapshot[], gap))();
    return true;
  }

  subscribe(listener: () => void): Disposable {
    this.listeners.add(listener);
    return { dispose: () => this.listeners.delete(listener) };
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }
}
