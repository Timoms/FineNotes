/**
 * The full template picker, after GoodNotes: page size, paper colour and
 * orientation; paper colour, line colour and spacing; My templates and every
 * built-in template in sections; Cancel / Apply. It serves both "add a page"
 * and "change this page's template".
 *
 * The plugin owns the picker's layout, state and flow. The host draws what
 * needs FineNotes' renderer or vault — the size controls, the template
 * browser with its previews and My templates, the colour mixer — and turns
 * the choice into one undoable edit (the `templates` capability).
 */

import type {
  HostMount,
  LibraryPaper,
  PageHandle,
  TemplateBrowser,
  TemplateCatalogue,
  TemplatePaperStyle,
  TemplateSelection,
  TemplateService,
  TemplateSize,
  TemplateStart,
  TemplateTarget,
  UiService,
  ViewContext,
} from "../../sdk";

/** The line colour the custom line mixer starts at when the template keeps its own. */
const DEFAULT_RULE_MIX = "#9aa0ab";

/** Open the full picker for `page`, unless the host refuses (it tells the user why). */
export function openTemplatePicker(
  ui: UiService,
  templates: TemplateService,
  view: ViewContext,
  page: PageHandle,
  target: TemplateTarget,
): void {
  const start = templates.start(view, page, target);
  if (!start) return;
  ui.openDialog(
    view,
    target.mode === "add" ? "Paper" : "Change template",
    [
      {
        kind: "mount",
        id: "picker",
        render: (mount) => {
          const picker = new TemplatePicker(mount, templates, view, page, target, start);
          picker.render();
        },
      },
    ],
    { width: "wide" },
  );
}

/** The picker drawn into a dialog's mount. */
class TemplatePicker {
  private readonly catalogue: TemplateCatalogue;
  private ruling: string;
  private color: string;
  private style: TemplatePaperStyle;
  private size: TemplateSize;
  private styleEl: HTMLElement | null = null;
  /** Which row's custom colour mixer is open under it, if any. */
  private mixing: "paper" | "rule" | null = null;
  private browser: TemplateBrowser | null = null;
  /** The paper from My templates chosen, if one is (it wins over the ruling). */
  private paper: LibraryPaper | null = null;

  constructor(
    private readonly mount: HostMount,
    private readonly templates: TemplateService,
    private readonly view: ViewContext,
    private readonly page: PageHandle,
    private readonly target: TemplateTarget,
    private readonly start: TemplateStart,
  ) {
    this.catalogue = templates.catalogue();
    this.ruling = start.paper.ruling;
    this.color = start.paper.color;
    this.style = { ...start.paper.style };
    this.size = { ...start.size };
  }

  render(): void {
    const { mount } = this;
    const root = mount.element;
    root.addClass("finenotes-x-templates");

    this.templates.paperControls(
      this.view,
      root.createDiv({ cls: "finenotes-x-templates-controls" }),
      {
        keepSize: this.start.keepSize,
        size: this.size,
        color: this.color,
        onChange: (state) => {
          this.size = state.size;
          // A paper colour picked in the list replaces a custom one.
          if (state.color !== this.color) delete this.style.paper;
          this.color = state.color;
          this.renderStyle();
          this.repaint();
        },
      },
    );
    this.styleEl = root.createDiv({ cls: "finenotes-x-paper-style" });
    this.renderStyle();

    // Failures are reported for the plugin, like any of its callbacks.
    const apply = mount.guard(() => this.apply());

    // My templates first, in the same scrolling list as the built-in papers.
    this.browser = this.templates.browser(this.view, this.page, root.createDiv(), {
      selected: this.ruling,
      onSelect: (selection) => this.choose(selection),
      onActivate: (selection) => {
        this.choose(selection);
        apply();
      },
      onRemoved: (file) => {
        if (this.paper?.file === file) this.choose({ kind: "built-in", ruling: this.ruling });
      },
    });
    mount.onClose(() => {
      this.browser?.dispose();
      this.browser = null;
      this.styleEl = null;
    });

    const footer = root.createDiv({ cls: "finenotes-x-templates-footer" });
    const cancel = footer.createEl("button", { text: "Cancel" });
    cancel.addEventListener("click", () => mount.close());
    const applyButton = footer.createEl("button", { cls: "mod-cta", text: "Apply" });
    applyButton.addEventListener("click", apply);

    this.repaint();
    // Bring the preselected template into view.
    const frame = window.requestAnimationFrame(() => this.browser?.reveal());
    mount.onClose(() => window.cancelAnimationFrame(frame));
  }

  private repaint(): void {
    this.browser?.repaint({ color: this.color, style: this.style }, this.size);
  }

  private choose(selection: TemplateSelection): void {
    if (selection.kind === "built-in") {
      this.ruling = selection.ruling;
      this.paper = null;
    } else {
      this.paper = selection.paper;
    }
    this.browser?.show(selection);
  }

  /** The paper colour shown: the custom one, or the fill of the paper colour chosen. */
  private shownPaper(): string {
    const chosen = this.catalogue.paperColors.find((color) => color.id === this.color);
    return (this.style.paper ?? chosen?.paper ?? "#ffffff").toLowerCase();
  }

  /**
   * Paper colour, line colour and spacing: rows of swatches and steps under
   * the size and orientation, each choice repainting the previews at once.
   */
  private renderStyle(): void {
    const el = this.styleEl;
    if (!el) return;
    el.empty();
    const set = (patch: TemplatePaperStyle): void => {
      this.mixing = null;
      this.style = { ...this.style, ...patch };
      for (const key of Object.keys(this.style) as Array<keyof TemplatePaperStyle>) {
        if (this.style[key] === undefined) delete this.style[key];
      }
      this.renderStyle();
      this.repaint();
    };
    const shownPaper = this.shownPaper();
    const { paperSwatches, ruleSwatches, spacingSteps } = this.catalogue;

    const paperRow = el.createDiv({ cls: "finenotes-x-paper-style-row" });
    paperRow.createSpan({ cls: "finenotes-x-paper-style-label", text: "Paper" });
    for (const swatch of paperSwatches) {
      this.swatch(paperRow, swatch.label, swatch.color, swatch.color === shownPaper, () =>
        set({ paper: swatch.color }),
      );
    }
    const paperCustom = !paperSwatches.some((swatch) => swatch.color === shownPaper);
    this.customSwatch(paperRow, "paper", "Any paper colour", paperCustom ? shownPaper : null);
    this.mixer(el, "paper", shownPaper, (paper) => set({ paper }));

    const ruleRow = el.createDiv({ cls: "finenotes-x-paper-style-row" });
    ruleRow.createSpan({ cls: "finenotes-x-paper-style-label", text: "Lines" });
    for (const swatch of ruleSwatches) {
      const on = (swatch.color ?? undefined) === this.style.rule;
      const button = this.swatch(ruleRow, swatch.label, swatch.color ?? shownPaper, on, () =>
        set({ rule: swatch.color ?? undefined }),
      );
      if (swatch.color === null) button.addClass("is-default");
    }
    const rule = this.style.rule;
    const ruleCustom = rule !== undefined && !ruleSwatches.some((swatch) => swatch.color === rule);
    this.customSwatch(ruleRow, "rule", "Any line colour", ruleCustom ? rule : null);
    this.mixer(el, "rule", rule ?? DEFAULT_RULE_MIX, (color) => set({ rule: color }));

    const spacingRow = el.createDiv({ cls: "finenotes-x-paper-style-row" });
    spacingRow.createSpan({ cls: "finenotes-x-paper-style-label", text: "Spacing" });
    const steps = spacingRow.createDiv({ cls: "finenotes-x-segmented" });
    for (const step of spacingSteps) {
      const on = (this.style.spacing ?? 1) === step.k;
      const button = steps.createEl("button", { cls: "clickable-icon", text: step.label });
      button.toggleClass("is-active", on);
      button.setAttribute("aria-pressed", String(on));
      button.addEventListener("click", () => set({ spacing: step.k === 1 ? undefined : step.k }));
    }
  }

  /**
   * The last swatch of a row: any colour. A ring of every hue, holding the
   * colour when it is one of no preset; a tap opens the mixer under the row.
   */
  private customSwatch(
    row: HTMLElement,
    which: "paper" | "rule",
    label: string,
    color: string | null,
  ): void {
    const open = this.mixing === which;
    const button = row.createEl("button", {
      cls: "finenotes-x-paper-swatch is-custom clickable-icon",
      attr: { "aria-label": label, title: label, "aria-expanded": String(open) },
    });
    const disc = button.createSpan({ cls: "finenotes-x-paper-swatch-disc" });
    if (color)
      disc.createSpan({ cls: "finenotes-x-paper-swatch-own" }).setCssStyles({ background: color });
    button.toggleClass("is-active", color !== null || open);
    button.addEventListener("click", () => {
      this.mixing = open ? null : which;
      this.renderStyle();
    });
  }

  /**
   * The custom colour mixer under the rows, for `which` when it is open. The
   * mixer reports only when its + is tapped, so dragging across the square
   * or the hue never picks a colour half way, and nothing here redraws the
   * mixer while a finger is on it.
   */
  private mixer(
    el: HTMLElement,
    which: "paper" | "rule",
    initial: string,
    use: (color: string) => void,
  ): void {
    if (this.mixing !== which) return;
    const panel = el.createDiv({ cls: "finenotes-x-paper-style-mixer" });
    this.mount.colorMixer(panel, initial, use);
  }

  private swatch(
    row: HTMLElement,
    label: string,
    color: string,
    on: boolean,
    pick: () => void,
  ): HTMLButtonElement {
    const button = row.createEl("button", {
      cls: "finenotes-x-paper-swatch clickable-icon",
      attr: { "aria-label": label, title: label, "aria-pressed": String(on) },
    });
    button
      .createSpan({ cls: "finenotes-x-paper-swatch-disc" })
      .setCssStyles({ backgroundColor: color });
    button.toggleClass("is-active", on);
    button.addEventListener("click", pick);
    return button;
  }

  /** Close the picker and hand the choice to the host as one undoable edit. */
  private apply(): Promise<void> {
    const paper = this.paper;
    this.mount.close();
    if (paper)
      return this.templates.apply(this.view, this.page, this.target, { kind: "library", paper });
    return this.templates.apply(this.view, this.page, this.target, {
      kind: "paper",
      paper: { ruling: this.ruling, color: this.color, style: { ...this.style } },
      size: { ...this.size },
    });
  }
}
