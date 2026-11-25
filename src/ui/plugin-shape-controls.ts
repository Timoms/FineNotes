import { setIcon } from "obsidian";
import type { Control, GridSize } from "../sdk";
import { renderColorPicker } from "../view/color-picker";
import type { ToolControlContext } from "./plugin-tool-controls";
import { shapeDashGlyph, shapeFillGlyph, shapeGlyph, shapeHeadGlyph } from "./tool-graphics";

type Presets = Extract<Control, { kind: "shape-presets" }>;
type SizePicker = Extract<Control, { kind: "grid-size" }>;
type ColorPicker = Extract<Control, { kind: "color-picker" }>;
type StyleChoices = Extract<Control, { kind: "shape-style-choices" }>;

const sizeLabel = (size: GridSize): string => `${size.rows} × ${size.cols}`;

export function renderShapePresets(
  parent: HTMLElement,
  control: Presets,
  context: ToolControlContext,
): void {
  const buttons = control.groups.flatMap((group, index) => {
    if (index > 0) parent.createDiv({ cls: "finenotes-x-popover-divider" });
    const row = parent.createDiv({ cls: "finenotes-x-plugin-shape-group" });
    return group.map((choice) => {
      const button = row.createEl("button", {
        cls: "finenotes-x-shape clickable-icon",
        attr: { "aria-label": choice.label, title: choice.label },
      });
      button.append(shapeGlyph(choice.id, parent.ownerDocument));
      const caption =
        choice.id === "table" ? button.createSpan({ cls: "finenotes-x-shape-caption" }) : null;
      if (caption) button.addClass("is-table");
      button.addEventListener("click", () => {
        const state = context.guard(control.read)();
        if (!state) return;
        if (choice.id === "table" && state.mode === "table" && context.openSubmenu) {
          context.guard(context.openSubmenu)(button, "Table size", control.tableOptions);
          return;
        }
        context.guard(control.change)(choice.id);
        update();
        context.refresh?.();
      });
      return { button, caption, choice };
    });
  });
  const update = (): void => {
    const state = context.guard(control.read)();
    if (!state) return;
    for (const { button, caption, choice } of buttons) {
      const selected = choice.id === state.mode;
      button.toggleClass("is-active", selected);
      button.setAttribute("aria-pressed", String(selected));
      if (caption) {
        const label = sizeLabel(state.tableSize);
        caption.setText(label);
        button.setAttribute("aria-label", `Table, ${label}: pick a size, then drag on the page`);
        button.setAttribute("title", `Table, ${label}`);
        button.setAttribute("aria-haspopup", "dialog");
      }
    }
  };
  update();
  context.watch?.(update);
}

export function renderGridSize(
  parent: HTMLElement,
  control: SizePicker,
  context: ToolControlContext,
): void {
  parent.addClass("finenotes-x-table-picker");
  const title = parent.createDiv({ cls: "finenotes-x-popover-label" });
  const grid = parent.createDiv({ cls: "finenotes-x-table-grid" });
  grid.setCssProps({ "--finenotes-x-grid-columns": String(control.columns) });
  const cells: { button: HTMLButtonElement; size: GridSize }[] = [];
  const show = (size: GridSize): void => {
    title.setText(`${control.label} · ${sizeLabel(size)}`);
    for (const cell of cells)
      cell.button.toggleClass(
        "is-picked",
        cell.size.rows <= size.rows && cell.size.cols <= size.cols,
      );
  };
  for (let rows = 1; rows <= control.rows; rows++) {
    for (let cols = 1; cols <= control.columns; cols++) {
      const size = { rows, cols };
      const button = grid.createEl("button", {
        cls: "finenotes-x-table-pick clickable-icon",
        attr: { "aria-label": `${sizeLabel(size)} table` },
      });
      button.addEventListener("pointerenter", () => show(size));
      button.addEventListener("focus", () => show(size));
      button.addEventListener("click", () => {
        context.guard(control.change)(size);
        context.close?.();
        context.refresh?.();
      });
      cells.push({ button, size });
    }
  }
  const update = (): void => {
    const size = context.guard(control.read)();
    if (size) show(size);
  };
  grid.addEventListener("pointerleave", update);
  update();
  context.watch?.(update);
}

export function renderColorPickerControl(
  parent: HTMLElement,
  control: ColorPicker,
  context: ToolControlContext,
): void {
  if (control.presentation === "detail" || !context.openSubmenu) {
    const picker = parent.createDiv();
    const choose = (color: string | null, custom: boolean): void => {
      context.guard(control.change)(color, custom);
      if (control.closeOnChange !== false) context.close?.();
      context.refresh?.();
    };
    const update = (): void => {
      const state = context.guard(control.read)();
      if (!state) return;
      picker.empty();
      renderColorPicker(picker, {
        ...state,
        onPick: (color) => choose(color, false),
        onCustom: (color) => choose(color, true),
        ...(control.pickFromPage
          ? {
              onEyedropper: () => {
                context.close?.();
                if (control.pickFromPage) context.guard(control.pickFromPage)();
              },
            }
          : {}),
      });
    };
    update();
    if (control.closeOnChange === false) context.watch?.(update);
    return;
  }
  const button = parent.createEl("button", {
    cls: "finenotes-x-shape-color clickable-icon",
    attr: { "aria-label": control.label, title: control.label, "aria-haspopup": "dialog" },
  });
  const disc = button.createSpan({ cls: "finenotes-x-text-disc" });
  setIcon(button.createSpan({ cls: "finenotes-x-text-caret" }), "chevron-down");
  const update = (): void => {
    const state = context.guard(control.read)();
    if (!state) return;
    disc.setCssStyles({ background: state.current ?? "transparent" });
    button.setAttribute("aria-label", `${control.label} ${state.current ?? "none"}`);
  };
  update();
  context.watch?.(update);
  button.addEventListener("click", () => {
    if (!context.openSubmenu) return;
    context.guard(context.openSubmenu)(button, control.label, [
      { ...control, presentation: "detail" },
    ]);
  });
}

export function renderShapeStyleChoices(
  parent: HTMLElement,
  control: StyleChoices,
  context: ToolControlContext,
): void {
  parent.addClass("finenotes-x-shape-style-popover");
  parent.createDiv({ cls: "finenotes-x-popover-label", text: control.label });
  const row = parent.createDiv({ cls: "finenotes-x-text-row" });
  const buttons = control.choices.map((choice) => {
    const button = row.createEl("button", {
      cls: "finenotes-x-text-option is-flag clickable-icon",
      attr: { "aria-label": choice.label, title: choice.label },
    });
    button.addEventListener("click", () => {
      context.guard(control.change)(choice.id);
      update();
      context.refresh?.();
    });
    return { button, choice };
  });
  const update = (): void => {
    const state = context.guard(control.read)();
    if (!state) return;
    for (const { button, choice } of buttons) {
      const graphic = choice.graphic;
      button.empty();
      if (graphic.kind === "fill")
        button.append(
          shapeFillGlyph(
            graphic.value === "none" ? undefined : graphic.value,
            state.color,
            parent.ownerDocument,
          ),
        );
      else if (graphic.kind === "line")
        button.append(
          shapeDashGlyph(
            graphic.value === "solid" ? undefined : graphic.value,
            parent.ownerDocument,
          ),
        );
      else
        button.append(
          shapeHeadGlyph(
            graphic.end,
            graphic.value === "none" ? undefined : graphic.value,
            parent.ownerDocument,
          ),
        );
      const selected = choice.id === state.selected;
      button.toggleClass("is-active", selected);
      button.setAttribute("aria-pressed", String(selected));
    }
  };
  update();
  context.watch?.(update);
}
