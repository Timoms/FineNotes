import type { EditingActionsRegistry } from "./editing-actions";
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
import { isShapeMode } from "../ink/shape-geometry";
import { TEXT_ALIGNS, TEXT_FONTS } from "../model/document";
import type {
  Control,
  ContributionId,
  Disposable,
  FloatingWindowHandle,
  FloatingWindowMount,
  FloatingWindowOptions,
  ToolbarContribution,
  UiService,
  ViewContext,
  ViewHandle,
} from "../sdk/types";
import type { CommandRegistry } from "./commands";
import type { CompanionPaletteRegistry } from "./companion";
import type { FloatingPlace } from "../sdk/calculator";
import type { PluginSession } from "./host";
import type { PageActionRegistry } from "./page-actions";
import type { PageSelectionRegistry } from "./page-selection";
import type { ToolPorts, ToolRegistry } from "./tools";

/** A plugin toolbar item, as the toolbar sees it. */
export interface PluginToolbarItem {
  readonly id: ContributionId;
  readonly legacyToolbarId?: string;
  readonly label: string;
  readonly icon: string;
  readonly hideInPractice?: boolean;
  /** Shows a caret for an item whose active state has options. */
  readonly hasOptions?: boolean;
  readonly showCaret?: boolean;
  readonly selectable?: boolean;
  /** Run the item's action in the notebook view it was tapped in. */
  readonly run: (view: ViewHandle | null) => void;
  /** For a tool's item: whether the tool is in hand in `view`. */
  readonly isActive?: (view: ViewHandle | null) => boolean;
  /** Present options for a host editing target without changing the selected tool. */
  readonly showOptions?: (view: ViewHandle | null) => void;
}

/** Existing layout ids reserved for specific migrated built-in contributions. */
export const RESERVED_TOOLBAR_ALIASES: Readonly<Record<string, ContributionId>> = {
  ai: "assistance/button",
  image: "insertion/image",
  pdf: "insertion/pdf",
  stickers: "stickers/stickers",
  "sticky-notes": "stickers/sticky-notes",
  "math-symbols": "math-symbols/button",
  calculator: "calculator/button",
  "add-page": "page-templates/button",
  "page-template": "page-templates/change",
  "save-template": "page-templates/save-page-button",
  "bookmark-page": "page-bookmarks/button",
  "copy-page-link": "page-links/button",
  "clear-page": "page-clearing/button",
  "duplicate-page": "page-structure/duplicate-button",
  "delete-page": "page-structure/delete-button",
  "page-title": "page-contents/button",
  ruler: "ruler/button",
  pen: "pen/button",
  shape: "shape/button",
  text: "text/button",
  select: "selection/button",
  laser: "laser/button",
  eraser: "eraser/standard",
  "eraser-stroke": "eraser/stroke",
  "eraser-line": "eraser/ruled",
};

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
    /** Omitted means `"normal"`. */
    width?: "normal" | "wide";
    /** Wraps every plugin callback the dialog calls. */
    guard: GuardedCall;
    /** The user (or anything else) closed it. */
    closed: () => void;
  }): Disposable;
  openContentsTitle?(dialog: {
    index: number;
    current?: string;
    section?: boolean;
    submit: (title: string) => void;
    closed: () => void;
  }): Disposable;
}

/** A checked floating window request, as the view opens it. */
export interface FloatingWindowRequest {
  view: ViewHandle;
  className: string;
  title: string;
  label: string;
  closeLabel?: string;
  minimise: boolean;
  min?: { w: number; h: number };
  firstPlace?: (bounds: { w: number; h: number }) => FloatingPlace | undefined;
  place: () => FloatingPlace | null;
  savePlace: (place: FloatingPlace) => void;
  /** The plugin's toolbar item to show active while open. */
  toolbarItem?: ContributionId;
  /** Wraps plugin callbacks the window calls from DOM events. */
  guard: PluginSession["guard"];
  render: (mount: FloatingWindowMount) => void;
  /** The window went away, whatever closed it. Called once. */
  closed: () => void;
}

/** An open floating window, as the view hands it back. */
export interface HostFloatingWindow extends Disposable {
  raise(): void;
}

/** One plugin-owned furniture section in the host's existing notebook settings dialog. */
export class NotebookFurnitureRegistry {
  private owner: {
    session: PluginSession;
    controls: (view: ViewContext) => readonly Control[];
  } | null = null;

  register(
    session: PluginSession,
    controls: (view: ViewContext) => readonly Control[],
  ): Disposable {
    return session.contribute(() => {
      if (this.owner)
        throw new PluginHostError(
          "DuplicateContribution",
          session.pluginId,
          "Notebook furniture controls already registered",
        );
      const owner = { session, controls };
      this.owner = owner;
      return {
        dispose: () => {
          if (this.owner === owner) this.owner = null;
        },
      };
    });
  }

  forView(view: ViewHandle | null): { controls: readonly Control[]; guard: GuardedCall } | null {
    const owner = this.owner;
    const context = view && owner?.session.viewContext(view);
    if (!owner || !context) return null;
    const controls = owner.session.guard(owner.controls)(context);
    return controls ? { controls, guard: owner.session.guard } : null;
  }
}

export interface UiPorts {
  editingActions?: EditingActionsRegistry;
  toolbar: ToolbarRegistry;
  notebookFurniture?: NotebookFurnitureRegistry;
  commands: CommandRegistry;
  dialogs: DialogPort;
  notice: (message: string) => void;
  /** For toolbar items that pick a drawing tool; without it they are refused. */
  tools?: ToolRegistry;
  /** Host presentation shared by plugin toolbar menus and tool options. */
  openOptions?: ToolPorts["openOptions"];
  pageActions?: PageActionRegistry;
  pageSelection?: PageSelectionRegistry;
  confirm?: (options: { title: string; message: string; cta: string; warning?: boolean }) => {
    answer: Promise<boolean>;
    dispose(): void;
  };
  /** The radial pen menu's palettes; without it `companionPalette` is refused. */
  companion?: CompanionPaletteRegistry;
  /** Windows floating over a notebook view; without it `floatingWindow` is refused. */
  floatingWindows?: (request: FloatingWindowRequest) => HostFloatingWindow;
}

/** The `ui` capability provider, for the plugin host. */
export function uiProvider(ports: UiPorts): (session: PluginSession) => UiService {
  return (session) => ({
    notebookFurniture: (controls) => {
      if (!ports.notebookFurniture)
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "Notebook settings are unavailable",
        );
      return ports.notebookFurniture.register(session, controls);
    },
    openToolbarMenu: (view, id, title, controls) => {
      checkContributionId(session.pluginId, id);
      return openOwnedOptions(ports, session, view, id, title, controls);
    },
    toolbar: (item) => addToolbarItem(ports, session, item),
    pageAction: (item) => {
      if (!ports.pageActions)
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "This FolioWorks has no page actions",
        );
      return ports.pageActions.register(session, item);
    },
    pageSelectionAction: (item) => {
      if (!ports.pageSelection)
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "Page selection actions are unavailable",
        );
      return ports.pageSelection.register(session, item);
    },
    editingActions: (item) => {
      if (!ports.editingActions)
        throw new PluginHostError("Unsupported", session.pluginId, "Content menus are unavailable");
      return ports.editingActions.register(session, item);
    },
    pageMove: (item) => {
      if (!ports.pageSelection)
        throw new PluginHostError("Unsupported", session.pluginId, "Page moving is unavailable");
      return ports.pageSelection.registerMove(session, item);
    },
    confirm: async (view, options) => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      if (!ports.confirm)
        throw new PluginHostError("Unsupported", session.pluginId, "Confirmation is unavailable");
      if (
        !options ||
        [options.title, options.message, options.cta].some(
          (value) => typeof value !== "string" || !value.trim() || value.length > 500,
        )
      )
        throw new PluginHostError("InvalidInput", session.pluginId, "Invalid confirmation text");
      const dialog = ports.confirm(options);
      const owned = view.resources.add(dialog);
      try {
        return (await dialog.answer) && session.isCurrent(view);
      } finally {
        owned.dispose();
      }
    },
    sectionAction: (item) => {
      if (!ports.pageActions)
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "This FolioWorks has no section actions",
        );
      return ports.pageActions.registerSection(session, item);
    },
    promptContentsTitle: (view, options) => {
      if (!session.isCurrent(view))
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      if (!Number.isInteger(options.index) || options.index < 0)
        throw new PluginHostError("InvalidInput", session.pluginId, "Invalid page index");
      if (!ports.dialogs.openContentsTitle)
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "This FolioWorks has no contents dialog",
        );
      let handle: Disposable | null = null;
      let closed = false;
      const dialog = ports.dialogs.openContentsTitle({
        index: options.index,
        current: options.current,
        section: options.section,
        submit: (title) => {
          if (!session.isCurrent(view)) {
            ports.notice("FolioWorks: this document is no longer available.");
            return;
          }
          session.guard(options.submit)(title);
        },
        closed: () => {
          closed = true;
          handle?.dispose();
        },
      });
      if (closed) dialog.dispose();
      else handle = view.resources.add(dialog);
      return handle ?? { dispose: () => {} };
    },
    openDialog: (view, title, controls, options = {}) => {
      if (view && !session.isCurrent(view)) {
        throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
      }
      checkControls(session, controls);
      const width = options.width ?? "normal";
      if (width !== "normal" && width !== "wide") {
        throw new PluginHostError("InvalidInput", session.pluginId, "Unknown dialog width");
      }
      const owner = view?.resources ?? session.resources;
      let handle: Disposable | null = null;
      let closed = false;
      const dialog = ports.dialogs.open({
        title,
        controls,
        width,
        guard: session.guard,
        // Closed by the user: stop owning it.
        closed: () => {
          closed = true;
          handle?.dispose();
        },
      });
      if (closed) {
        dialog.dispose();
        return { dispose: () => {} };
      }
      handle = owner.add(dialog);
      return handle;
    },
    notice: (message) => ports.notice(message),
    companionPalette: (palette) => {
      if (!ports.companion)
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "This FolioWorks has no companion palettes",
        );
      return ports.companion.register(session, palette);
    },
    floatingWindow: (view, options, render) =>
      openFloatingWindow(ports, session, view, options, render),
  });
}

/** Largest floating window side a plugin may ask for, px. */
const MAX_WINDOW_SIDE = 10_000;

const isSize = (value: unknown): value is { w: number; h: number } =>
  typeof value === "object" &&
  value !== null &&
  [(value as { w: unknown }).w, (value as { h: unknown }).h].every(
    (side) =>
      typeof side === "number" && Number.isFinite(side) && side > 0 && side <= MAX_WINDOW_SIDE,
  );

/** A place the plugin handed back, copied; null when it is not one. */
function checkedPlace(value: unknown): FloatingPlace | null {
  if (typeof value !== "object" || value === null) return null;
  const { x, y, w, h, minimised } = value as Record<string, unknown>;
  if (![x, y].every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  if (!isSize({ w, h })) return null;
  const place: FloatingPlace = { x: x as number, y: y as number, w: w as number, h: h as number };
  if (minimised === true) place.minimised = true;
  return place;
}

function openFloatingWindow(
  ports: UiPorts,
  session: PluginSession,
  view: ViewContext,
  options: FloatingWindowOptions,
  render: (mount: FloatingWindowMount) => void,
): FloatingWindowHandle {
  const invalid = (message: string): never => {
    throw new PluginHostError("InvalidInput", session.pluginId, message);
  };
  if (!ports.floatingWindows)
    throw new PluginHostError(
      "Unsupported",
      session.pluginId,
      "This FolioWorks has no floating windows",
    );
  if (!session.isCurrent(view))
    throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
  if (typeof options !== "object" || options === null) return invalid("Invalid window options");
  const text = (value: unknown): value is string =>
    typeof value === "string" && value.trim() !== "" && value.length <= 200;
  if (
    typeof options.className !== "string" ||
    !/^finenotes-x-[a-z0-9-]{1,60}$/.test(options.className)
  )
    invalid("A window class must be finenotes-x-…");
  if (!text(options.title) || !text(options.label)) invalid("A window needs a title and a label");
  if (options.closeLabel !== undefined && !text(options.closeLabel)) invalid("Invalid close label");
  if (options.minimise !== undefined && typeof options.minimise !== "boolean")
    invalid("Invalid minimise");
  if (options.min !== undefined && !isSize(options.min)) invalid("Invalid minimum size");
  for (const callback of [options.place, options.savePlace, render])
    if (typeof callback !== "function") invalid("Invalid window callbacks");
  for (const callback of [options.firstPlace, options.closed])
    if (callback !== undefined && typeof callback !== "function")
      invalid("Invalid window callbacks");
  if (options.toolbarItem !== undefined) checkContributionId(session.pluginId, options.toolbarItem);

  const firstPlace = options.firstPlace;
  let open = true;
  let owned: Disposable | null = null;
  const frame = ports.floatingWindows({
    view: view.id,
    className: options.className,
    title: options.title,
    label: options.label,
    closeLabel: options.closeLabel,
    minimise: options.minimise === true,
    min: options.min ? { w: options.min.w, h: options.min.h } : undefined,
    firstPlace: firstPlace
      ? (bounds) => checkedPlace(session.guard(firstPlace)({ ...bounds })) ?? undefined
      : undefined,
    place: () => checkedPlace(session.guard(options.place)()),
    savePlace: (place) => session.guard(options.savePlace)({ ...place }),
    toolbarItem: options.toolbarItem,
    guard: session.guard,
    render,
    closed: () => {
      open = false;
      owned?.dispose();
      if (options.closed) session.guard(options.closed)();
    },
  });
  if (!open) {
    frame.dispose();
    return { isOpen: false, raise: () => {}, dispose: () => {} };
  }
  // Released with the view binding at the latest: the plugin stopping closes it.
  owned = view.resources.add(frame);
  const handle = owned;
  return {
    get isOpen() {
      return open;
    },
    raise: () => {
      if (open) frame.raise();
    },
    dispose: () => handle.dispose(),
  };
}

function openOwnedOptions(
  ports: UiPorts,
  session: PluginSession,
  view: ViewContext,
  id: ContributionId,
  title: string,
  controls: readonly Control[],
): Disposable {
  if (!session.isCurrent(view))
    throw new PluginHostError("StaleContext", session.pluginId, "The view has moved on");
  if (!ports.openOptions)
    throw new PluginHostError("Unsupported", session.pluginId, "No toolbar menu host");
  checkControls(session, controls);
  let handle: Disposable | null = null;
  let closed = false;
  const menu = ports.openOptions({
    view: view.id,
    anchor: id,
    title,
    controls,
    guard: session.guard,
    closed: () => {
      closed = true;
      handle?.dispose();
    },
  });
  if (closed) {
    menu.dispose();
    return { dispose: () => {} };
  }
  handle = view.resources.add(menu);
  return handle;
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
      "This FolioWorks has no plugin tools",
    );
  }
  if (("menu" in action || "accessory" in action || "selectable" in action) && !openOptions) {
    throw new PluginHostError(
      "Unsupported",
      session.pluginId,
      "This FolioWorks has no plugin toolbar menus",
    );
  }
  if (!item.label.trim()) {
    throw new PluginHostError("InvalidInput", session.pluginId, `"${item.id}" has no label`);
  }
  if (
    item.legacyToolbarId !== undefined &&
    RESERVED_TOOLBAR_ALIASES[item.legacyToolbarId] !== item.id
  ) {
    throw new PluginHostError(
      "PermissionDenied",
      session.pluginId,
      `Toolbar id "${item.legacyToolbarId}" is not reserved for "${item.id}"`,
    );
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
  const selectable =
    "accessory" in action ? action.accessory : "selectable" in action ? action.selectable : null;
  const isActive = (view: ViewHandle | null): boolean => {
    if (!selectable) return false;
    const context = session.viewContext(view);
    return context !== null && session.guard(selectable.active)(context) === true;
  };
  const showMenu = (
    view: ViewHandle | null,
    build: (view: ViewContext) => readonly Control[],
  ): void => {
    session.guard(() => {
      if (!openOptions) {
        throw new PluginHostError(
          "Unsupported",
          session.pluginId,
          "This FolioWorks has no plugin toolbar menus",
        );
      }
      const context = session.viewContext(view);
      if (!context) return;
      openOwnedOptions(
        ports,
        session,
        context,
        item.id,
        item.optionsTitle ?? item.label,
        build(context),
      );
    })();
  };
  return session.contribute(() => {
    taken();
    const remove = ports.toolbar.add({
      id: item.id,
      legacyToolbarId: item.legacyToolbarId,
      label: item.label,
      icon: item.icon,
      hideInPractice: item.hideInPractice,
      hasOptions: selectable !== null || "menu" in action,
      showCaret: item.showCaret,
      selectable: "selectable" in action,
      showOptions: selectable
        ? (view) => showMenu(view, selectable.options)
        : "menu" in action
          ? (view) => showMenu(view, action.menu)
          : undefined,
      run: (view) => {
        if ("command" in action) ports.commands.execute(action.command, view);
        else if ("tool" in action) tools?.tap(action.tool, view, item.id);
        else if ("run" in action) {
          void session.guard(() => {
            const context = session.viewContext(view);
            if (context) return action.run(context);
          })();
        } else if ("menu" in action) showMenu(view, action.menu);
        else if (selectable) {
          if (isActive(view)) showMenu(view, selectable.options);
          else
            session.guard(() => {
              const context = session.viewContext(view);
              if (context) selectable.activate(context);
            })();
        }
      },
      isActive:
        "tool" in action
          ? (view) => tools?.isInHand(action.tool, view) ?? false
          : selectable
            ? isActive
            : undefined,
    });
    return { dispose: remove };
  });
}

/** Reject controls the host cannot draw sensibly. */
export function checkControls(session: PluginSession, controls: readonly Control[]): void {
  for (const control of controls) {
    if (control.kind === "menu-list") {
      const ids = new Set<string>();
      for (const group of control.groups) {
        for (const row of group.items) {
          if (
            !row.id ||
            ids.has(row.id) ||
            !row.label.trim() ||
            !row.icon.trim() ||
            typeof row.enabled !== "boolean" ||
            (row.on !== undefined && (typeof row.on !== "boolean" || !control.toggle))
          )
            throw new PluginHostError("InvalidInput", session.pluginId, "Invalid menu row");
          ids.add(row.id);
        }
      }
    }
    if (
      control.kind === "swatches" &&
      (!control.choices.length ||
        control.choices.some(
          (choice) => !choice.label.trim() || !/^#[0-9a-f]{6}$/i.test(choice.color),
        ))
    )
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid color swatches");
    if (
      control.kind === "mount" &&
      (typeof control.id !== "string" || !control.id || typeof control.render !== "function")
    )
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid mount");
    if (
      control.kind === "preview-size" &&
      (![control.min, control.max, control.steps].every(Number.isFinite) ||
        control.min <= 0 ||
        control.min >= control.max ||
        !Number.isInteger(control.steps) ||
        control.steps < 1)
    )
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid preview size range");
    if (control.kind === "option-choices") {
      const ids = new Set<string>();
      for (const choice of control.choices) {
        const graphic = choice.graphic;
        if (
          !choice.id ||
          !choice.label.trim() ||
          ids.has(choice.id) ||
          (choice.font !== undefined && !TEXT_FONTS.includes(choice.font)) ||
          (graphic &&
            (!["alignment", "list", "border-width", "corner"].includes(graphic.kind) ||
              (graphic.kind === "alignment" && !TEXT_ALIGNS.includes(graphic.value)) ||
              (graphic.kind === "list" && !["bullet", "number", "task"].includes(graphic.value)) ||
              (graphic.kind === "border-width" &&
                graphic.value !== null &&
                (!Number.isFinite(graphic.value) || graphic.value <= 0)) ||
              (graphic.kind === "corner" &&
                (!Number.isFinite(graphic.value) || graphic.value < 0))))
        )
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid option choice");
        ids.add(choice.id);
      }
      if (!ids.size || !["row", "grid", "list", "presets"].includes(control.layout))
        throw new PluginHostError("InvalidInput", session.pluginId, "Invalid option choices");
    }
    if (control.kind === "submenu" && control.presentation === "text" && !control.textGraphic)
      throw new PluginHostError("InvalidInput", session.pluginId, "No text menu graphic");
    if (control.kind === "shape-presets") {
      const ids = new Set<string>();
      for (const group of control.groups) {
        if (!group.length)
          throw new PluginHostError("InvalidInput", session.pluginId, "Empty shape group");
        for (const choice of group) {
          const id: unknown = choice.id;
          if (!isShapeMode(id) || id === "auto" || ids.has(id) || !choice.label.trim())
            throw new PluginHostError("InvalidInput", session.pluginId, "Invalid shape choice");
          ids.add(id);
        }
      }
      if (!ids.size)
        throw new PluginHostError("InvalidInput", session.pluginId, "No shape choices");
    }
    if (
      control.kind === "grid-size" &&
      (!Number.isInteger(control.rows) ||
        !Number.isInteger(control.columns) ||
        control.rows < 1 ||
        control.columns < 1 ||
        control.rows > 20 ||
        control.columns > 20)
    )
      throw new PluginHostError("InvalidInput", session.pluginId, "Invalid grid size");
    if (control.kind === "shape-style-choices") {
      const ids = new Set<string>();
      for (const choice of control.choices) {
        const graphic = choice.graphic;
        if (
          !choice.id ||
          ids.has(choice.id) ||
          !choice.label.trim() ||
          !graphic ||
          (graphic.kind === "fill" && !["none", "soft", "solid"].includes(graphic.value)) ||
          (graphic.kind === "line" && !["solid", "dash", "dot"].includes(graphic.value)) ||
          (graphic.kind === "head" &&
            (!["start", "end"].includes(graphic.end) ||
              !["none", "open", "filled"].includes(graphic.value))) ||
          !["fill", "line", "head"].includes(graphic.kind)
        )
          throw new PluginHostError("InvalidInput", session.pluginId, "Invalid shape style choice");
        ids.add(choice.id);
      }
      if (!ids.size)
        throw new PluginHostError("InvalidInput", session.pluginId, "No shape style choices");
    }
    if (control.kind === "switch-menu") {
      const ids = new Set([control.fallback.id]);
      if (!control.fallback.id || !control.fallback.label.trim() || !control.fallback.icon.trim())
        throw new PluginHostError(
          "InvalidInput",
          session.pluginId,
          `Invalid switch menu "${control.id}"`,
        );
      for (const choice of control.choices) {
        if (
          !choice.id ||
          ids.has(choice.id) ||
          !choice.label.trim() ||
          !choice.currentLabel.trim() ||
          !choice.icon.trim()
        )
          throw new PluginHostError(
            "InvalidInput",
            session.pluginId,
            `Invalid switch menu "${control.id}"`,
          );
        ids.add(choice.id);
      }
      if (!control.choices.length)
        throw new PluginHostError(
          "InvalidInput",
          session.pluginId,
          `Empty switch menu "${control.id}"`,
        );
    }
    if (control.kind === "choice-cards") {
      const ids = new Set<string>();
      for (const choice of control.choices) {
        if (
          !choice.id ||
          !choice.label.trim() ||
          ids.has(choice.id) ||
          ![
            "ruler",
            "triangle",
            "protractor",
            "selection-rect",
            "selection-freehand",
            "selection-lines",
            "selection-single",
          ].includes(choice.graphic)
        ) {
          throw new PluginHostError(
            "InvalidInput",
            session.pluginId,
            `Invalid choice in "${control.id}"`,
          );
        }
        ids.add(choice.id);
      }
      if (!ids.size) {
        throw new PluginHostError(
          "InvalidInput",
          session.pluginId,
          `Choice control "${control.id}" has no choices`,
        );
      }
    }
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
    if (control.kind === "group" || control.kind === "submenu") {
      checkControls(session, control.children);
    }
    if (control.kind === "shape-presets") checkControls(session, control.tableOptions);
  }
}
