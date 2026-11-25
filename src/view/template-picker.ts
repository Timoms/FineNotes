/**
 * The parts of choosing a page template, after GoodNotes, drawn by the host:
 * {@link PaperControls} (size, colour, orientation), {@link TemplateGrid}
 * (every template, previewed with the real painter) and
 * {@link MyTemplatesSection} (the papers a user imported).
 *
 * The "New notebook" dialog uses them directly. The full picker that adds a
 * page or changes a page's template belongs to the built-in `page-templates`
 * plugin, which gets these parts through the `templates` capability
 * (`ui/template-widgets.ts`).
 */

import { type PaperStyle, styledBackdrop } from "../canvas/paper-style";
import { Menu, setIcon } from "obsidian";
import { LIGHT_PAPER, drawSynthetic } from "../canvas/backdrop";
import type { PageGeometry, Ruling, SyntheticBackdrop } from "../model/document";
import type { PaperEntry } from "../model/paper-library";
import { PAGE_SIZES, PAPER_COLORS, type PaperColorId, TEMPLATE_SECTIONS } from "../model/templates";
import { KEEP_SIZE } from "../plugin-host/templates";

/** How wide a template preview card is drawn, in CSS px. */
const PREVIEW_WIDTH = 96;

/** Paint a template preview into `canvas`, `cssWidth` CSS px wide. */
export function paintTemplatePreview(
  canvas: HTMLCanvasElement,
  backdrop: SyntheticBackdrop,
  geometry: PageGeometry,
  cssWidth: number,
): void {
  const dpr = window.devicePixelRatio || 1;
  const k = (cssWidth / geometry.width) * dpr;
  canvas.width = Math.max(1, Math.round(geometry.width * k));
  canvas.height = Math.max(1, Math.round(geometry.height * k));
  canvas.setCssStyles({ aspectRatio: `${geometry.width} / ${geometry.height}` });
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(k, 0, 0, k, 0, 0);
  // Rules are 1 page px; at this scale that is a tenth of a CSS pixel and
  // would vanish. Draw them about half a CSS pixel wide instead.
  const cssScale = cssWidth / geometry.width;
  drawSynthetic(ctx, backdrop, geometry, LIGHT_PAPER, Math.max(1, 0.5 / cssScale));
}

// --- Picker parts -------------------------------------------------------------

export interface PaperControlsState {
  /** A {@link PAGE_SIZES} id, or {@link KEEP_SIZE}. */
  sizeId: string;
  color: PaperColorId;
  landscape: boolean;
}

export interface PaperControlsOptions extends PaperControlsState {
  /** Offer "Current size", which keeps the page as it is, orientation included. */
  keepSize: boolean;
  onChange: (state: PaperControlsState) => void;
}

/** Page size, paper colour and orientation: the row above the templates. */
export class PaperControls {
  readonly state: PaperControlsState;
  private readonly portrait: HTMLButtonElement;
  private readonly landscape: HTMLButtonElement;

  constructor(
    bar: HTMLElement,
    private readonly options: PaperControlsOptions,
  ) {
    this.state = { sizeId: options.sizeId, color: options.color, landscape: options.landscape };

    const size = bar.createEl("select", { cls: "dropdown" });
    size.setAttribute("aria-label", "Page size");
    if (options.keepSize) size.createEl("option", { text: "Current size", value: KEEP_SIZE });
    for (const s of PAGE_SIZES) size.createEl("option", { text: s.label, value: s.id });
    size.value = this.state.sizeId;
    size.addEventListener("change", () => {
      this.state.sizeId = size.value;
      this.syncOrientation();
      this.changed();
    });

    const color = bar.createEl("select", { cls: "dropdown" });
    color.setAttribute("aria-label", "Paper colour");
    for (const c of PAPER_COLORS) color.createEl("option", { text: c.label, value: c.id });
    color.value = this.state.color;
    color.addEventListener("change", () => {
      this.state.color = color.value as PaperColorId;
      this.changed();
    });

    const orient = bar.createDiv({ cls: "finenotes-x-segmented is-icons" });
    this.portrait = orient.createEl("button", { cls: "clickable-icon" });
    setIcon(this.portrait, "rectangle-vertical");
    this.portrait.setAttribute("aria-label", "Portrait");
    this.landscape = orient.createEl("button", { cls: "clickable-icon" });
    setIcon(this.landscape, "rectangle-horizontal");
    this.landscape.setAttribute("aria-label", "Landscape");
    this.portrait.addEventListener("click", () => this.setLandscape(false));
    this.landscape.addEventListener("click", () => this.setLandscape(true));
    this.syncOrientation();
  }

  private setLandscape(landscape: boolean): void {
    this.state.landscape = landscape;
    this.syncOrientation();
    this.changed();
  }

  /** "Current size" keeps the page as it is, orientation included. */
  private syncOrientation(): void {
    const keep = this.state.sizeId === KEEP_SIZE;
    for (const [button, value] of [
      [this.portrait, false],
      [this.landscape, true],
    ] as const) {
      button.disabled = keep;
      button.toggleClass("is-active", !keep && this.state.landscape === value);
      button.setAttribute("aria-pressed", String(!keep && this.state.landscape === value));
    }
  }

  private changed(): void {
    this.options.onChange({ ...this.state });
  }
}

export interface TemplateGridOptions {
  selected: Ruling;
  onSelect: (ruling: Ruling) => void;
  /** A double tap: choose this one and be done. */
  onActivate?: (ruling: Ruling) => void;
  /**
   * `"all"` opens every section; `"selected"` only the one holding the
   * selection, which keeps a dialog that asks other questions too compact.
   */
  open?: "all" | "selected";
  /** Preview width in CSS px. */
  previewWidth?: number;
}

/** Every paper template in GoodNotes' sections, each previewed with the real painter. */
export class TemplateGrid {
  readonly el: HTMLElement;
  private selected: Ruling;
  private readonly cards: Array<{ ruling: Ruling; root: HTMLElement; canvas: HTMLCanvasElement }> =
    [];

  constructor(
    parent: HTMLElement,
    private readonly options: TemplateGridOptions,
  ) {
    this.selected = options.selected;
    this.el = parent.createDiv({ cls: "finenotes-x-templates-sections" });
    for (const section of TEMPLATE_SECTIONS) {
      const details = this.el.createEl("details", { cls: "finenotes-x-templates-section" });
      details.open =
        options.open !== "selected" || section.templates.some((t) => t.ruling === this.selected);
      const summary = details.createEl("summary");
      setIcon(summary.createSpan({ cls: "finenotes-x-templates-chevron" }), "chevron-down");
      summary.createSpan({ text: section.title });
      const row = details.createDiv({ cls: "finenotes-x-templates-row" });
      for (const template of section.templates) {
        const root = row.createEl("button", {
          cls: "finenotes-x-template-card is-large clickable-icon",
        });
        root.setAttribute("aria-label", template.name);
        const canvas = root.createEl("canvas", { cls: "finenotes-x-template-preview" });
        root.createDiv({ cls: "finenotes-x-template-name", text: template.name });
        root.addEventListener("click", () => {
          this.select(template.ruling);
          this.options.onSelect(template.ruling);
        });
        root.addEventListener("dblclick", () => {
          this.select(template.ruling);
          this.options.onActivate?.(template.ruling);
        });
        this.cards.push({ ruling: template.ruling, root, canvas });
      }
    }
    this.sync();
  }

  get ruling(): Ruling {
    return this.selected;
  }

  select(ruling: Ruling): void {
    this.selected = ruling;
    this.sync();
  }

  /** Paint every preview on `color` paper at `geometry`, in `style` when given. */
  repaint(color: PaperColorId, geometry: PageGeometry, style: PaperStyle = {}): void {
    const width = this.options.previewWidth ?? PREVIEW_WIDTH;
    for (const card of this.cards) {
      paintTemplatePreview(card.canvas, styledBackdrop(card.ruling, color, style), geometry, width);
    }
  }

  /**
   * Bring the selected card into view — scrolling only its row and this
   * grid, never an ancestor: `scrollIntoView` would also scroll Obsidian's
   * own workspace on iPad.
   */
  reveal(): void {
    const card = this.cards.find((c) => c.ruling === this.selected)?.root;
    const row = card?.parentElement;
    if (!card || !row) return;
    const box = card.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    row.scrollLeft += box.left + box.width / 2 - (rowBox.left + rowBox.width / 2);
    const panel = this.el.getBoundingClientRect();
    if (box.top < panel.top) this.el.scrollTop -= panel.top - box.top + 8;
    else if (box.bottom > panel.bottom) this.el.scrollTop += box.bottom - panel.bottom + 8;
  }

  /**
   * Show no card as chosen (a paper from My templates is), or (`false`) the
   * chosen ruling again.
   */
  setDimmed(dimmed: boolean): void {
    this.dimmed = dimmed;
    this.sync();
  }

  private dimmed = false;

  private sync(): void {
    for (const card of this.cards) {
      const active = !this.dimmed && card.ruling === this.selected;
      card.root.toggleClass("is-selected", active);
      card.root.setAttribute("aria-pressed", String(active));
    }
  }
}

// --- My templates ----------------------------------------------------------

/**
 * "My templates" (`model/paper-library.ts`): the papers a user imported, a
 * card per PDF page, offered above the built-in papers. The host lists and
 * paints them, and imports more.
 */
export interface PaperLibraryHost {
  list(): Promise<PaperEntry[]>;
  /** Paint `entry` as a preview `cssWidth` wide; called again when its PDF page has rendered. */
  paint(canvas: HTMLCanvasElement, entry: PaperEntry, cssWidth: number): void;
  /**
   * Import a PDF or picture from the device. Must start its picker inside the
   * tap (iPadOS opens one only then). True when papers were added.
   */
  importFile(host: HTMLElement): Promise<boolean>;
  /** Import a PDF or picture already in the vault. True when papers were added. */
  importFromVault(): Promise<boolean>;
  /** Create or edit a native paper in the configured vault paper folder. */
  createGenerated?(): Promise<boolean>;
  editGenerated?(entry: PaperEntry): Promise<boolean>;
  /** Browse the community template gallery. True when papers were added from it. */
  browseCommunity?(): Promise<boolean>;
  /** Share a template with the community gallery; `path` preselects it. */
  shareTemplate?(path?: string): void;
  /** Delete a template from My templates, once the user agrees. True when it went. */
  deleteTemplate?(path: string): Promise<boolean>;
}

export interface MyTemplatesOptions {
  host: PaperLibraryHost;
  /**
   * A card per template file, not per page: a new notebook takes a whole
   * template (every page of a planner). The entry chosen is its first page.
   */
  wholeFiles?: boolean;
  previewWidth?: number;
  onChoose: (entry: PaperEntry) => void;
  onActivate?: (entry: PaperEntry) => void;
  /** A template was deleted; a dialog that had it chosen lets go of it. */
  onRemoved?: (path: string) => void;
}

/**
 * "My templates" (`model/paper-library.ts`): a section like the built-in
 * ones, with cards to bring templates in (from the device, from the vault,
 * from the community gallery) and a card for each paper. Used by the
 * template picker and the New notebook dialog.
 */
export class MyTemplatesSection {
  readonly el: HTMLElement;
  private cards: Array<{ entry: PaperEntry; root: HTMLElement; canvas: HTMLCanvasElement }> = [];
  private chosen: PaperEntry | null = null;
  private alive = true;

  constructor(
    parent: HTMLElement,
    private readonly options: MyTemplatesOptions,
  ) {
    this.el = parent.createDiv({ cls: "finenotes-x-my-papers" });
    void this.render();
  }

  /** Show `entry` as chosen, or none. */
  select(entry: PaperEntry | null): void {
    this.chosen = entry;
    this.sync();
  }

  /** Repaint the previews of `path`'s pages: one of its PDF pages has rendered. */
  paperReady(path: string): void {
    const width = this.options.previewWidth ?? PREVIEW_WIDTH;
    for (const card of this.cards) {
      if (card.entry.path === path) this.options.host.paint(card.canvas, card.entry, width);
    }
  }

  /** Stop drawing: the dialog closed. */
  dispose(): void {
    this.alive = false;
  }

  private async render(): Promise<void> {
    const { host } = this.options;
    const width = this.options.previewWidth ?? PREVIEW_WIDTH;
    const all = await host.list().catch(() => [] as PaperEntry[]);
    if (!this.alive) return;
    // A whole template: the first page of each file, with its page count.
    const counts = new Map<string, number>();
    for (const entry of all) counts.set(entry.path, (counts.get(entry.path) ?? 0) + 1);
    const entries = this.options.wholeFiles ? all.filter((entry) => entry.page === 0) : all;
    this.el.empty();
    this.cards = [];
    const details = this.el.createEl("details", { cls: "finenotes-x-templates-section" });
    details.open = true;
    const summary = details.createEl("summary");
    setIcon(summary.createSpan({ cls: "finenotes-x-templates-chevron" }), "chevron-down");
    summary.createSpan({ text: "My templates" });
    const refresh = (added: boolean): void => {
      if (added && this.alive) void this.render();
    };
    // Small buttons beside the title: + (bring templates in) and Share.
    // Inside the summary, so a tap on them must not fold the section.
    const tools = summary.createSpan({ cls: "finenotes-x-my-papers-tools" });
    const tool = (icon: string, label: string): HTMLButtonElement => {
      const button = tools.createEl("button", {
        cls: "finenotes-x-my-papers-tool clickable-icon",
        attr: { "aria-label": label, title: label },
      });
      setIcon(button, icon);
      return button;
    };
    const add = tool("plus", "Add templates");
    const share = host.shareTemplate?.bind(host);
    if (share && entries.length > 0) {
      tool("share-2", "Share a template").addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        share();
      });
    }
    // The + opens a small list of its own buttons, not an Obsidian menu:
    // From files… must open the system picker inside the tap itself.
    const list = this.el.createDiv({ cls: "finenotes-x-my-papers-add is-hidden" });
    const close = (): void => {
      list.addClass("is-hidden");
      activeDocument.removeEventListener("pointerdown", outside, true);
    };
    const outside = (event: PointerEvent): void => {
      const target = event.target as Node | null;
      if (target && (list.contains(target) || add.contains(target))) return;
      close();
    };
    const item = (icon: string, label: string, run: (button: HTMLElement) => void): void => {
      const button = list.createEl("button", {
        cls: "finenotes-x-my-papers-add-item clickable-icon",
      });
      setIcon(button.createSpan({ cls: "finenotes-x-my-papers-add-icon" }), icon);
      button.createSpan({ text: label });
      button.addEventListener("click", () => {
        close();
        run(button);
      });
    };
    const browse = host.browseCommunity?.bind(host);
    const create = host.createGenerated?.bind(host);
    if (create) item("wand-sparkles", "Create paper…", () => void create().then(refresh));
    if (browse) item("globe", "Community templates…", () => void browse().then(refresh));
    item("file-up", "From files…", (button) => void host.importFile(button).then(refresh));
    item("folder-open", "From vault…", () => void host.importFromVault().then(refresh));
    add.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (!list.hasClass("is-hidden")) {
        close();
        return;
      }
      list.removeClass("is-hidden");
      activeDocument.addEventListener("pointerdown", outside, true);
    });
    const row = details.createDiv({ cls: "finenotes-x-templates-row" });
    for (const entry of entries) {
      const pages = counts.get(entry.path) ?? 1;
      const name =
        this.options.wholeFiles && pages > 1
          ? `${entry.name.replace(/ · 1$/, "")} · ${pages} pages`
          : entry.name;
      // The card and its ⋯ side by side in a frame: a button cannot hold a button.
      const frame = row.createDiv({ cls: "finenotes-x-template-card-frame" });
      const root = frame.createEl("button", {
        cls: "finenotes-x-template-card is-large clickable-icon",
        attr: { "aria-label": name, title: name },
      });
      this.cardMenu(frame, entry, pages);
      const canvas = root.createEl("canvas", { cls: "finenotes-x-template-preview" });
      root.createDiv({ cls: "finenotes-x-template-name", text: name });
      root.addEventListener("click", () => this.options.onChoose(entry));
      root.addEventListener("dblclick", () => this.options.onActivate?.(entry));
      this.cards.push({ entry, root, canvas });
      host.paint(canvas, entry, width);
    }
    if (entries.length === 0) {
      row.createDiv({
        cls: "finenotes-x-my-papers-empty",
        text: "Tap + to create a paper, bring in a PDF or picture, or browse the community gallery.",
      });
    }
    this.sync();
  }

  /** The ⋯ on a card: share the template, or delete it (the whole file, every page). */
  private cardMenu(frame: HTMLElement, entry: PaperEntry, pages: number): void {
    const { host } = this.options;
    const path = entry.path;
    const share = entry.generated ? undefined : host.shareTemplate?.bind(host);
    const remove = host.deleteTemplate?.bind(host);
    const edit = entry.generated ? host.editGenerated?.bind(host) : undefined;
    if (!share && !remove && !edit) return;
    const more = frame.createEl("button", {
      cls: "finenotes-x-template-card-more clickable-icon",
      attr: { "aria-label": "Template options", title: "Template options" },
    });
    setIcon(more, "more-horizontal");
    more.addEventListener("click", (event) => {
      event.stopPropagation();
      const menu = new Menu();
      if (edit) {
        menu.addItem((item) =>
          item
            .setTitle("Edit paper…")
            .setIcon("pencil")
            .onClick(
              () =>
                void edit(entry).then((changed) => {
                  if (changed) void this.render();
                }),
            ),
        );
      }
      if (share) {
        menu.addItem((item) =>
          item
            .setTitle("Share…")
            .setIcon("share-2")
            .onClick(() => share(path)),
        );
      }
      if (remove) {
        menu.addItem((item) =>
          item
            .setTitle(pages > 1 ? `Delete template (${pages} pages)` : "Delete template")
            .setIcon("trash-2")
            .setWarning(true)
            .onClick(() => {
              void remove(path).then((gone) => {
                if (!gone || !this.alive) return;
                if (this.chosen?.path === path) this.chosen = null;
                this.options.onRemoved?.(path);
                void this.render();
              });
            }),
        );
      }
      const box = more.getBoundingClientRect();
      menu.showAtPosition({ x: box.left, y: box.bottom });
    });
  }

  private sync(): void {
    const chosen = this.chosen;
    for (const card of this.cards) {
      const on =
        chosen !== null && card.entry.path === chosen.path && card.entry.page === chosen.page;
      card.root.toggleClass("is-selected", on);
      card.root.setAttribute("aria-pressed", String(on));
    }
  }
}
