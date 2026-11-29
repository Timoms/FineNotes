/**
 * The `templates` capability: the host side of the page templates plugin.
 * The plugin owns the template picker and its flow; the host keeps what only
 * it can do — the paper catalogue, previews painted with the real paper
 * renderer, the vault template library and gallery, recent templates and the
 * undoable page edits — and checks everything a plugin hands back.
 *
 * Pure: no DOM, no Obsidian. The notebook view is reached through
 * {@link TemplatePorts}.
 */

import { parseHexColor } from "../model/colors";
import { PluginHostError } from "../sdk/errors";
import type {
  CoverChoices,
  InsertPosition,
  LibraryPaper,
  PageHandle,
  PaperControlsOptions,
  PreviewChoice,
  RecentTemplates,
  TemplateBrowser,
  TemplateCatalogue,
  TemplatePaper,
  TemplatePaperStyle,
  TemplateSelection,
  TemplateService,
  TemplateSize,
  TemplateStart,
  TemplateTarget,
  ViewContext,
  ViewHandle,
} from "../sdk";
import type { PluginSession } from "./host";

/** The size id meaning "leave the page the size it is". */
export const KEEP_SIZE = "keep";

/**
 * A paper of the template library as the view lists it. `entry` is the
 * view's own record; it never reaches a plugin.
 */
export interface HostLibraryPaper {
  id: string;
  name: string;
  file: string;
  entry: object;
}

export type HostTemplateSelection =
  { kind: "built-in"; ruling: string } | { kind: "library"; paper: HostLibraryPaper };

export type HostTemplateChoice =
  { kind: "paper"; paper: TemplatePaper; size: TemplateSize } | { kind: "library"; entry: object };

export interface HostTemplateBrowserOptions {
  selected: string;
  onSelect: (selection: HostTemplateSelection) => void;
  onActivate: (selection: HostTemplateSelection) => void;
  onRemoved: (file: string) => void;
}

export interface HostTemplateBrowser {
  repaint(paper: { color: string; style: TemplatePaperStyle }, size: TemplateSize): void;
  show(selection: { kind: "built-in"; ruling: string } | { kind: "library"; entry: object }): void;
  reveal(): void;
  dispose(): void;
}

/** What the notebook view provides. `epoch` and `page` identify the page as the plugin saw it. */
export interface TemplatePorts {
  ready(view: ViewHandle): boolean;
  catalogue: TemplateCatalogue;
  /** Every built-in template id the browser offers. */
  rulings: readonly string[];
  /** Every page size id but {@link KEEP_SIZE}. */
  sizeIds: readonly string[];
  recent(view: ViewHandle, epoch: number, page: PageHandle): RecentTemplates;
  start(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    target: TemplateTarget,
  ): TemplateStart | null;
  paperControls(view: ViewHandle, element: HTMLElement, options: PaperControlsOptions): void;
  browser(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    element: HTMLElement,
    options: HostTemplateBrowserOptions,
  ): HostTemplateBrowser;
  apply(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    target: TemplateTarget,
    choice: HostTemplateChoice,
  ): Promise<void>;
  cover(view: ViewHandle, epoch: number, page: PageHandle): CoverChoices;
  savePage(
    view: ViewHandle,
    epoch: number,
    page: PageHandle,
    current: () => boolean,
  ): Promise<void>;
  saveNotebook(view: ViewHandle): Promise<void>;
  openGallery(): Promise<void>;
  share(): Promise<void>;
  newNotebookFromTemplate(): void;
}

const POSITIONS: readonly InsertPosition[] = ["before", "after", "last"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isHex = (value: unknown): value is string =>
  typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);

const copyChoice = (choice: PreviewChoice): PreviewChoice => ({ ...choice });

/** The `templates` capability provider, for the plugin host. */
export function templateProvider(
  ports: TemplatePorts,
): (session: PluginSession) => TemplateService {
  return (session) => {
    const invalid = (message: string): never => {
      throw new PluginHostError("InvalidInput", session.pluginId, message);
    };
    const check = (view: ViewContext): void => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      if (!ports.ready(view.id))
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "No editable notebook in this view",
        );
    };

    const checkPosition = (position: unknown): void => {
      if (!POSITIONS.includes(position as InsertPosition))
        invalid("Invalid page insertion position");
    };
    const checkTarget = (target: TemplateTarget): TemplateTarget => {
      if (!isRecord(target)) return invalid("Invalid template target");
      if (target.mode === "change") return { mode: "change" };
      if (target.mode !== "add") return invalid("Invalid template target");
      checkPosition(target.position);
      return { mode: "add", position: target.position };
    };
    const checkColor = (color: unknown): string => {
      if (!ports.catalogue.paperColors.some((paper) => paper.id === color))
        invalid("Unknown paper colour");
      return color as string;
    };
    const checkStyle = (style: unknown): TemplatePaperStyle => {
      if (!isRecord(style)) return invalid("Invalid paper style");
      const copy: TemplatePaperStyle = {};
      for (const [key, value] of Object.entries(style)) {
        if (value === undefined) continue;
        if (key === "paper" || key === "rule") {
          if (!isHex(value)) invalid("Paper and line colours must be #rrggbb");
          copy[key] = (value as string).toLowerCase();
        } else if (key === "spacing") {
          if (!ports.catalogue.spacingSteps.some((step) => step.k === value))
            invalid("Unknown line spacing");
          copy.spacing = value as number;
        } else invalid(`Unknown paper style "${key}"`);
      }
      return copy;
    };
    const checkSize = (size: unknown): TemplateSize => {
      if (!isRecord(size) || typeof size.landscape !== "boolean") return invalid("Invalid size");
      if (size.sizeId !== KEEP_SIZE && !ports.sizeIds.includes(size.sizeId as string))
        invalid("Unknown page size");
      return { sizeId: size.sizeId as string, landscape: size.landscape };
    };
    const checkPaper = (paper: unknown): TemplatePaper => {
      if (!isRecord(paper)) return invalid("Invalid paper");
      if (!ports.rulings.includes(paper.ruling as string)) invalid("Unknown template");
      return {
        ruling: paper.ruling as string,
        color: checkColor(paper.color),
        style: checkStyle(paper.style),
      };
    };

    // Library papers handed to this plugin, and the view's records behind them.
    const libraryEntries = new WeakMap<LibraryPaper, object>();
    const libraryPaper = (paper: HostLibraryPaper): LibraryPaper => {
      const handed: LibraryPaper = Object.freeze({
        id: paper.id,
        name: paper.name,
        file: paper.file,
      });
      libraryEntries.set(handed, paper.entry);
      return handed;
    };
    const libraryEntry = (paper: unknown): object => {
      const entry =
        typeof paper === "object" && paper !== null
          ? libraryEntries.get(paper as LibraryPaper)
          : undefined;
      return entry ?? invalid("Unknown library paper");
    };
    const selectionFor = (selection: HostTemplateSelection): TemplateSelection =>
      selection.kind === "library"
        ? { kind: "library", paper: libraryPaper(selection.paper) }
        : { kind: "built-in", ruling: selection.ruling };

    return {
      catalogue: () => ({
        paperColors: ports.catalogue.paperColors.map((color) => ({ ...color })),
        paperSwatches: ports.catalogue.paperSwatches.map((swatch) => ({ ...swatch })),
        ruleSwatches: ports.catalogue.ruleSwatches.map((swatch) => ({ ...swatch })),
        spacingSteps: ports.catalogue.spacingSteps.map((step) => ({ ...step })),
      }),
      recent: (view, page) => {
        check(view);
        const recent = ports.recent(view.id, view.documentEpoch, page);
        const choices = recent.choices.map(copyChoice);
        return {
          choices,
          add: (id, position) => {
            check(view);
            checkPosition(position);
            if (!choices.some((choice) => choice.id === id)) invalid("Unknown template");
            recent.add(id, position);
          },
        };
      },
      start: (view, page, target) => {
        check(view);
        const start = ports.start(view.id, view.documentEpoch, page, checkTarget(target));
        return start
          ? {
              paper: { ...start.paper, style: { ...start.paper.style } },
              size: { ...start.size },
              keepSize: start.keepSize,
            }
          : null;
      },
      paperControls: (view, element, options) => {
        check(view);
        if (!isRecord(options) || typeof options.keepSize !== "boolean")
          invalid("Invalid paper controls");
        const size = checkSize(options.size);
        if (size.sizeId === KEEP_SIZE && !options.keepSize) invalid("Unknown page size");
        ports.paperControls(view.id, element, {
          size,
          color: checkColor(options.color),
          keepSize: options.keepSize,
          onChange: (state) =>
            session.guard(options.onChange)({ size: { ...state.size }, color: state.color }),
        });
      },
      browser: (view, page, element, options) => {
        check(view);
        if (!isRecord(options) || !ports.rulings.includes(options.selected))
          invalid("Unknown template");
        const browser = ports.browser(view.id, view.documentEpoch, page, element, {
          selected: options.selected,
          onSelect: (selection) => session.guard(options.onSelect)(selectionFor(selection)),
          onActivate: (selection) => session.guard(options.onActivate)(selectionFor(selection)),
          onRemoved: (file) => session.guard(options.onRemoved)(file),
        });
        // Released with the view binding at the latest: the plugin stopping drops it.
        const owned = view.resources.add({ dispose: () => browser.dispose() });
        const handle: TemplateBrowser = {
          repaint: (paper, size) => {
            if (!isRecord(paper)) invalid("Invalid paper");
            browser.repaint(
              { color: checkColor(paper.color), style: checkStyle(paper.style) },
              checkSize(size),
            );
          },
          show: (selection) => {
            if (!isRecord(selection)) invalid("Invalid template selection");
            if (selection.kind === "library")
              browser.show({ kind: "library", entry: libraryEntry(selection.paper) });
            else if (selection.kind === "built-in" && ports.rulings.includes(selection.ruling))
              browser.show({ kind: "built-in", ruling: selection.ruling });
            else invalid("Invalid template selection");
          },
          reveal: () => browser.reveal(),
          dispose: () => owned.dispose(),
        };
        return handle;
      },
      apply: async (view, page, target, choice) => {
        check(view);
        const checkedTarget = checkTarget(target);
        if (!isRecord(choice)) return invalid("Invalid template choice");
        let checked: HostTemplateChoice;
        if (choice.kind === "library") {
          checked = { kind: "library", entry: libraryEntry(choice.paper) };
        } else if (choice.kind === "paper") {
          checked = {
            kind: "paper",
            paper: checkPaper(choice.paper),
            size: checkSize(choice.size),
          };
        } else return invalid("Invalid template choice");
        await ports.apply(view.id, view.documentEpoch, page, checkedTarget, checked);
      },
      cover: (view, page) => {
        check(view);
        const picker = ports.cover(view.id, view.documentEpoch, page);
        return {
          read: () => {
            check(view);
            const state = picker.read();
            return {
              ...state,
              choices: state.choices.map(copyChoice),
              colors: state.colors.map((color) => ({ ...color })),
            };
          },
          change: (id, color) => {
            check(view);
            const state = picker.read();
            if (
              !state.choices.some((choice) => choice.id === id) ||
              typeof color !== "string" ||
              !parseHexColor(color)
            )
              invalid("Invalid cover choice");
            picker.change(id, color);
          },
        };
      },
      savePage: async (view, page) => {
        check(view);
        await ports.savePage(view.id, view.documentEpoch, page, () => session.isCurrent(view));
      },
      saveNotebook: async (view) => {
        check(view);
        await ports.saveNotebook(view.id);
      },
      openGallery: () => ports.openGallery(),
      share: () => ports.share(),
      newNotebookFromTemplate: () => ports.newNotebookFromTemplate(),
    };
  };
}
