import { PluginHostError } from "../sdk/errors";
import { checkContributionId } from "../sdk/ids";
import type {
  Disposable,
  PageSelectionActionContribution,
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
    PageSelectionSlot,
    { session: PluginSession; item: PageSelectionActionContribution }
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
    checkContributionId(session.pluginId, item.id);
    if (!SLOTS.includes(item.slot) || typeof item.run !== "function")
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page selection action");
    const check = (): void => {
      if (this.entries.has(item.slot))
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          `Selection action ${item.slot} is already owned`,
        );
    };
    check();
    return session.contribute(() => {
      check();
      const entry = { session, item };
      this.entries.set(item.slot, entry);
      this.changed();
      return {
        dispose: () => {
          if (this.entries.get(item.slot) === entry) {
            this.entries.delete(item.slot);
            this.changed();
          }
        },
      };
    });
  }

  has(slot: PageSelectionSlot): boolean {
    return this.entries.has(slot);
  }

  run(slot: PageSelectionSlot, view: ViewHandle | null, indexes: readonly number[]): boolean {
    const entry = this.entries.get(slot);
    if (!entry) return false;
    const context = entry.session.viewContext(view);
    if (!context || indexes.length === 0 || new Set(indexes).size !== indexes.length) {
      this.notice("FineNotes: the selected pages are no longer available.");
      return true;
    }
    const pages = indexes.map((index) => this.pageAt(context.id, context.documentEpoch, index));
    if (pages.some((page) => !page)) {
      this.notice("FineNotes: the selected pages have changed.");
      return true;
    }
    void entry.session.guard(() => entry.item.run(context, pages as PageSnapshot[]))();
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
