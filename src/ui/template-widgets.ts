/**
 * The host widgets behind the `templates` capability: the page size, paper
 * colour and orientation controls, and the template browser (My templates
 * and every built-in template, previewed with the real paper painter). They
 * reuse the parts the New notebook dialog is built from
 * (src/view/template-picker.ts), so both look and behave alike.
 */

import { PAPER_SWATCHES, RULE_SWATCHES, SPACING_STEPS } from "../canvas/paper-style";
import type { PageGeometry, Ruling } from "../model/document";
import type { PaperEntry } from "../model/paper-library";
import { PAPER_COLORS, type PaperColorId, sizeGeometry } from "../model/templates";
import type {
  HostTemplateBrowser,
  HostTemplateBrowserOptions,
  HostLibraryPaper,
} from "../plugin-host/templates";
import { KEEP_SIZE } from "../plugin-host/templates";
import type { PaperControlsOptions, TemplateCatalogue } from "../sdk";
import {
  MyTemplatesSection,
  PaperControls,
  type PaperLibraryHost,
  TemplateGrid,
} from "../view/template-picker";

/** The paper style choices the template picker offers. */
export function templateCatalogue(): TemplateCatalogue {
  return {
    paperColors: PAPER_COLORS.map((color) => ({
      id: color.id,
      label: color.label,
      paper: color.paper,
    })),
    paperSwatches: PAPER_SWATCHES.map((swatch) => ({ ...swatch })),
    ruleSwatches: RULE_SWATCHES.map((swatch) => ({ ...swatch })),
    spacingSteps: SPACING_STEPS.map((step) => ({ ...step })),
  };
}

/** Draw the page size, paper colour and orientation controls into `element`. */
export function mountPaperControls(element: HTMLElement, options: PaperControlsOptions): void {
  new PaperControls(element, {
    keepSize: options.keepSize,
    sizeId: options.size.sizeId,
    color: options.color as PaperColorId,
    landscape: options.size.landscape,
    onChange: (state) =>
      options.onChange({
        size: { sizeId: state.sizeId, landscape: state.landscape },
        color: state.color,
      }),
  });
}

/** A template browser the view keeps, to repaint My templates as PDF pages render. */
export interface TemplateBrowserWidget extends HostTemplateBrowser {
  paperReady(path: string): void;
}

/**
 * Draw the template browser into `element`: My templates first (when the
 * view has a library), then every built-in template, in one scrolling list.
 * `geometry` is the reference page's, for previews at "Current size".
 */
export function mountTemplateBrowser(
  element: HTMLElement,
  library: PaperLibraryHost | undefined,
  geometry: PageGeometry,
  options: HostTemplateBrowserOptions,
): TemplateBrowserWidget {
  const paperOf = (entry: PaperEntry): HostLibraryPaper => ({
    id: `${entry.path}#${entry.page}`,
    name: entry.name,
    file: entry.path,
    entry,
  });
  const grid = new TemplateGrid(element, {
    selected: options.selected as Ruling,
    onSelect: (ruling) => options.onSelect({ kind: "built-in", ruling }),
    onActivate: (ruling) => options.onActivate({ kind: "built-in", ruling }),
  });
  let papers: MyTemplatesSection | null = null;
  if (library) {
    papers = new MyTemplatesSection(createDiv(), {
      host: library,
      onChoose: (entry) => options.onSelect({ kind: "library", paper: paperOf(entry) }),
      onActivate: (entry) => options.onActivate({ kind: "library", paper: paperOf(entry) }),
      onRemoved: (path) => options.onRemoved(path),
    });
    grid.el.prepend(papers.el);
  }
  return {
    repaint: (paper, size) => {
      const at = size.sizeId === KEEP_SIZE ? geometry : sizeGeometry(size.sizeId, size.landscape);
      grid.repaint(paper.color as PaperColorId, at, paper.style);
    },
    show: (selection) => {
      if (selection.kind === "library") {
        grid.setDimmed(true);
        papers?.select(selection.entry as PaperEntry);
      } else {
        grid.select(selection.ruling as Ruling);
        grid.setDimmed(false);
        papers?.select(null);
      }
    },
    reveal: () => grid.reveal(),
    paperReady: (path) => papers?.paperReady(path),
    dispose: () => papers?.dispose(),
  };
}
