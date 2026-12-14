import { PluginHostError } from "../sdk/errors";
import { checkContributionId } from "../sdk/ids";
import type {
  Disposable,
  PageActionContribution,
  PageSnapshot,
  SectionActionContribution,
  SectionSnapshot,
  ViewHandle,
} from "../sdk";
import type { PageSection } from "../model/document";
import type { PluginSession } from "./host";
import type { ToolPorts } from "./tools";
import { checkControls } from "./ui";

export interface PageActionItem {
  readonly id: string;
  readonly slot?: "page-ribbon" | "contents-title" | "contents-remove" | "add-page";
  readonly section?:
    | "primary"
    | "contents"
    | "after-contents"
    | "after-details"
    | "add"
    | "template"
    | "after-add"
    | "after-template"
    | "destructive";
  readonly label: string;
  readonly icon: string;
  readonly warning?: boolean;
  readonly disabled?: boolean;
  readonly contentsLabel?: string;
  readonly showInPractice?: boolean;
  run(anchor?: HTMLElement): void;
}

interface Entry {
  session: PluginSession;
  action: PageActionContribution;
}

/** Page actions are resolved against a view and page identity when the menu opens. */
export class PageActionRegistry {
  private readonly entries = new Map<string, Entry>();
  private readonly sectionEntries = new Map<
    string,
    { session: PluginSession; action: SectionActionContribution }
  >();
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly pageAt: (
      view: ViewHandle,
      epoch: number,
      index: number,
    ) => PageSnapshot | null,
    private readonly notice: (message: string) => void,
    private readonly sectionAt?: (
      view: ViewHandle,
      epoch: number,
      index: number,
      section: PageSection,
    ) => SectionSnapshot | null,
    private readonly openOptions?: ToolPorts["openOptions"],
  ) {}

  register(session: PluginSession, action: PageActionContribution): Disposable {
    checkContributionId(session.pluginId, action.id);
    if ((typeof action.run === "function") === (typeof action.menu === "function"))
      throw new PluginHostError(
        "InvalidInput",
        session.pluginId,
        "A page action needs one handler or menu",
      );
    if (
      action.slot !== undefined &&
      !["page-ribbon", "contents-title", "contents-remove", "add-page"].includes(action.slot)
    )
      throw new PluginHostError("InvalidInput", session.pluginId, "Unknown page action slot");
    if (
      action.section !== undefined &&
      action.section !== "primary" &&
      action.section !== "after-contents" &&
      action.section !== "after-details" &&
      action.section !== "add" &&
      action.section !== "template" &&
      action.section !== "contents" &&
      action.section !== "after-add" &&
      action.section !== "after-template" &&
      action.section !== "destructive"
    )
      throw new PluginHostError("InvalidInput", session.pluginId, "Unknown page action section");
    const check = (): void => {
      if (this.entries.has(action.id) || this.sectionEntries.has(action.id))
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          `Page action "${action.id}" is already registered`,
        );
      if (
        action.slot &&
        [...this.entries.values()].some((entry) => entry.action.slot === action.slot)
      )
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          `Page action slot "${action.slot}" is already occupied`,
        );
    };
    check();
    return session.contribute(() => {
      check();
      const entry = { session, action };
      this.entries.set(action.id, entry);
      this.changed();
      return {
        dispose: () => {
          if (this.entries.get(action.id) === entry) {
            this.entries.delete(action.id);
            this.changed();
          }
        },
      };
    });
  }

  registerSection(session: PluginSession, action: SectionActionContribution): Disposable {
    checkContributionId(session.pluginId, action.id);
    if (
      typeof action.label !== "string" ||
      !action.label.trim() ||
      typeof action.icon !== "string" ||
      !action.icon.trim()
    )
      throw new PluginHostError(
        "InvalidInput",
        session.pluginId,
        "Section action needs a label and icon",
      );
    const check = (): void => {
      if (this.sectionEntries.has(action.id) || this.entries.has(action.id))
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          `Action "${action.id}" is already registered`,
        );
    };
    check();
    return session.contribute(() => {
      check();
      const entry = { session, action };
      this.sectionEntries.set(action.id, entry);
      this.changed();
      return {
        dispose: () => {
          if (this.sectionEntries.get(action.id) === entry) {
            this.sectionEntries.delete(action.id);
            this.changed();
          }
        },
      };
    });
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  items(view: ViewHandle | null, index: number): PageActionItem[] {
    if (!view || !Number.isInteger(index) || index < 0) return [];
    const result: PageActionItem[] = [];
    for (const entry of this.entries.values()) {
      const { action, session } = entry;
      const item = session.guard(() => {
        const context = session.viewContext(view);
        if (!context) return null;
        const page = this.pageAt(view, context.documentEpoch, index);
        if (!page) return null;
        const appearance = action.describe(context, { ...page });
        if (!appearance) return null;
        if (!appearance.label.trim() || !appearance.icon.trim())
          throw new PluginHostError(
            "InvalidInput",
            session.pluginId,
            `Page action "${action.id}" has no label or icon`,
          );
        return {
          id: action.id,
          slot: action.slot,
          section: action.section,
          showInPractice: action.showInPractice,
          ...appearance,
          run: (anchor?: HTMLElement) => {
            if (this.entries.get(action.id) !== entry || !session.isCurrent(context)) {
              this.notice("FolioWorks: this page action is no longer available.");
              return;
            }
            void session.guard(() => {
              const current = this.pageAt(view, context.documentEpoch, index);
              if (!current || current.id !== page.id) {
                this.notice("FolioWorks: the page has moved or is no longer available.");
                return;
              }
              const availability = action.describe(context, { ...current });
              if (!availability || availability.disabled) {
                this.notice("FolioWorks: this page action is no longer available.");
                return;
              }
              if (!action.menu) return action.run?.(context, { ...current });
              if (!this.openOptions || !anchor)
                throw new PluginHostError("Unsupported", session.pluginId, "No page menu invoker");
              const controls = action.menu(context, { ...current });
              checkControls(session, controls);
              let handle: Disposable | null = null;
              let closed = false;
              const menu = this.openOptions({
                view,
                anchor: action.id,
                invoker: anchor,
                title: availability.label,
                controls,
                guard: session.guard,
                closed: () => {
                  closed = true;
                  handle?.dispose();
                },
              });
              if (closed) menu.dispose();
              else handle = context.resources.add(menu);
            })();
          },
        };
      })();
      if (item) result.push(item);
    }
    return result;
  }

  sectionItems(view: ViewHandle | null, index: number, section: PageSection): PageActionItem[] {
    if (!view || !Number.isInteger(index) || index < 0 || !this.sectionAt) return [];
    const result: PageActionItem[] = [];
    for (const entry of this.sectionEntries.values()) {
      const { action, session } = entry;
      const context = session.viewContext(view);
      if (!context) continue;
      const page = this.pageAt(view, context.documentEpoch, index);
      const heading = this.sectionAt(view, context.documentEpoch, index, section);
      if (!page || !heading) continue;
      result.push({
        id: action.id,
        label: action.label,
        icon: action.icon,
        run: () => {
          if (this.sectionEntries.get(action.id) !== entry || !session.isCurrent(context)) {
            this.notice("FolioWorks: this section action is no longer available.");
            return;
          }
          const currentPage = this.pageAt(view, context.documentEpoch, index);
          const currentSection = this.sectionAt?.(view, context.documentEpoch, index, section);
          if (currentPage?.id !== page.id || currentSection?.id !== heading.id) {
            this.notice("FolioWorks: this section is no longer available.");
            return;
          }
          void session.guard(() =>
            action.run(context, { ...currentPage }, { ...currentSection }),
          )();
        },
      });
    }
    return result;
  }
}
