import { setIcon } from "obsidian";
import { contrastMark, hexToRgb, hsvToRgb, rgbToHex, rgbToHsv, sameColor } from "../model/colors";
import { sizeGlyphRadius } from "../model/eraser-sizes";
import { nearestStop } from "../model/pen-widths";
import { mmText, widthFromMm } from "../model/saved-pens";
import type { GuardedCall } from "../plugin-host/ui";
import type { Control } from "../sdk";
import { penGlyph } from "../view/pen-glyph-svg";
import { DialogKeyboard } from "../view/dialog-keyboard";
import { syncRangeFill } from "../view/range-fill";
import { shapeGlyph, strokePreview, widthButton } from "./tool-graphics";

type SizeControl = Extract<Control, { kind: "size-picker" }>;
type SwitchMenu = Extract<Control, { kind: "switch-menu" }>;
type ColorStrip = Extract<Control, { kind: "color-strip" }>;
type GraphicChoices = Extract<Control, { kind: "graphic-choices" }>;
type ToggleControl = Extract<Control, { kind: "toggle" }>;
type NumberControl = Extract<Control, { kind: "number" }>;
const SVG_NS = "http://www.w3.org/2000/svg";

export interface ToolControlContext {
  guard: GuardedCall;
  openSubmenu?: (anchor: HTMLElement, label: string, controls: readonly Control[]) => void;
  close?: () => void;
  watch?: (update: () => void) => void;
  refresh?: () => void;
  cleanup?: (dispose: () => void) => void;
}

function changed<T>(
  context: ToolControlContext,
  change: (value: T) => void | Promise<void>,
  value: T,
  update: () => void,
): void {
  const result = context.guard(change)(value);
  const finish = (): void => {
    context.guard(update)();
    context.refresh?.();
  };
  if (result instanceof Promise) void result.then(finish);
  else finish();
}

function circle(document: Document, size: number, stops: readonly number[]): SVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 28 28");
  svg.setAttribute("width", "28");
  svg.setAttribute("height", "28");
  svg.setAttribute("aria-hidden", "true");
  const ring = document.createElementNS(SVG_NS, "circle");
  ring.setAttribute("cx", "14");
  ring.setAttribute("cy", "14");
  ring.setAttribute("r", sizeGlyphRadius(size, stops[0], stops[stops.length - 1]).toFixed(2));
  ring.setAttribute("fill", "none");
  ring.setAttribute("stroke", "currentColor");
  ring.setAttribute("stroke-width", "1.5");
  svg.append(ring);
  return svg;
}

function validSizes(
  control: SizeControl,
  context: ToolControlContext,
): ReturnType<SizeControl["read"]> | undefined {
  return context.guard(() => {
    const state = control.read();
    const values = [
      state.value,
      state.defaultValue,
      state.previewScale,
      ...state.quick,
      ...state.presets,
      ...state.stops,
    ];
    if (
      !state.quick.length ||
      !state.presets.length ||
      !state.stops.length ||
      values.some((value) => !Number.isFinite(value) || value <= 0) ||
      state.stops.some((value, index) => index > 0 && value <= state.stops[index - 1]) ||
      (control.appearance === "stroke" &&
        (!state.stroke ||
          !Number.isFinite(state.stroke.scale) ||
          state.stroke.scale <= 0 ||
          !Number.isFinite(state.stroke.floor) ||
          state.stroke.floor < 0 ||
          !hexToRgb(state.stroke.color)))
    )
      throw new Error(`Invalid size picker "${control.id}"`);
    return state;
  })();
}

export function renderSizePicker(
  parent: HTMLElement,
  control: SizeControl,
  context: ToolControlContext,
): void {
  if (control.presentation === "detail") {
    renderSizeDetail(parent, control, context);
    return;
  }
  if (!context.openSubmenu) {
    renderSizeDetail(parent, control, context);
    return;
  }
  const row = parent.createDiv({ cls: "finenotes-x-plugin-size-quick" });
  const choices = row.createDiv({ cls: "finenotes-x-plugin-size-choices" });
  const refresh = (): void => {
    const state = validSizes(control, context);
    if (!state) return;
    choices.empty();
    for (const size of state.quick) {
      const label = context.guard(control.format)(size);
      if (label === undefined) return;
      const button =
        control.appearance === "stroke" && state.stroke
          ? widthButton(choices, size, state.stroke.style, () =>
              changed(context, control.change, size, refresh),
            )
          : choices.createEl("button", { cls: "finenotes-x-erasersize" });
      button.setAttribute("aria-label", `${control.label} ${label}`);
      button.setAttribute("aria-pressed", String(size === state.value));
      button.toggleClass("is-active", size === state.value);
      if (control.appearance !== "stroke") {
        button.append(circle(parent.ownerDocument, size, state.stops));
        button.addEventListener("click", () => changed(context, control.change, size, refresh));
      }
    }
  };
  refresh();
  context.watch?.(refresh);
  const button = row.createEl("button", {
    cls: "finenotes-x-chevron",
    attr: { "aria-label": control.label, "aria-haspopup": "dialog" },
  });
  setIcon(button, "chevron-down");
  button.addEventListener("click", () => {
    if (!context.openSubmenu) return;
    const child: SizeControl = {
      ...control,
      presentation: "detail",
      change: (value) => {
        const result = control.change(value);
        if (result instanceof Promise) return result.then(refresh);
        refresh();
        return undefined;
      },
    };
    context.guard(context.openSubmenu)(button, control.label, [child]);
  });
}

function renderSizeDetail(
  parent: HTMLElement,
  control: SizeControl,
  context: ToolControlContext,
): void {
  const initial = validSizes(control, context);
  if (!initial) return;
  parent.addClass("finenotes-x-width-popover");
  const head = parent.createDiv({ cls: "finenotes-x-width-head" });
  head.createDiv({ cls: "finenotes-x-popover-label", text: control.label });
  const readout = head.createSpan({ cls: "finenotes-x-width-readout" });
  const field =
    control.appearance === "stroke"
      ? readout.createEl("input", {
          cls: "finenotes-x-width-field",
          type: "text",
          attr: {
            inputmode: "decimal",
            spellcheck: "false",
            autocomplete: "off",
            "aria-label": `${control.label} in millimetres`,
          },
        })
      : null;
  if (field) readout.createSpan({ cls: "finenotes-x-width-unit", text: "mm" });
  const reset = head.createEl("button", {
    cls: "finenotes-x-width-reset clickable-icon",
    attr: {
      "aria-label": `Reset ${control.label.toLowerCase()}`,
      title: `Reset ${control.label.toLowerCase()}`,
    },
  });
  setIcon(reset, "rotate-ccw");
  const slider = parent.createDiv({ cls: "finenotes-x-width-slider" });
  const range = slider.createEl("input", {
    cls: "finenotes-x-width-range",
    type: "range",
    attr: { "aria-label": control.label },
  });
  range.min = "0";
  range.max = String(initial.stops.length - 1);
  range.step = "1";
  const drawStroke = control.appearance === "stroke" ? strokePreview(parent) : null;
  const ring = drawStroke
    ? null
    : parent
        .createDiv({ cls: "finenotes-x-size-preview", attr: { "aria-hidden": "true" } })
        .createDiv({ cls: "finenotes-x-size-preview-eraser" });
  const row = parent.createDiv({ cls: "finenotes-x-sizes" });
  const presets = new Map<number, HTMLButtonElement>();
  const show = (): void => {
    const state = validSizes(control, context);
    if (!state) return;
    const displayed = Math.max(state.value, state.stroke?.floor ?? 0);
    const label = context.guard(control.format)(displayed);
    if (label === undefined) return;
    if (field) {
      if (parent.ownerDocument.activeElement !== field) field.value = mmText(displayed);
      field.setAttribute("title", label);
    } else readout.setText(label);
    range.max = String(state.stops.length - 1);
    range.value = String(nearestStop(state.stops, displayed));
    syncRangeFill(range);
    if (ring) {
      const diameter = `${Math.max(2, state.value * state.previewScale).toFixed(1)}px`;
      ring.setCssStyles({ width: diameter, height: diameter });
    }
    if (drawStroke && state.stroke)
      drawStroke(
        Math.max(0.5, displayed * state.stroke.scale) * state.previewScale,
        state.stroke.color,
        state.stroke.style,
      );
    for (const [size, button] of presets) button.toggleClass("is-active", size === state.value);
  };
  for (const size of initial.presets) {
    const label = context.guard(control.format)(size);
    if (label === undefined) return;
    const pick = (): void =>
      changed(context, control.change, size, () => {
        show();
        context.close?.();
      });
    const button =
      control.appearance === "stroke" && initial.stroke
        ? widthButton(row, size, initial.stroke.style, pick)
        : row.createEl("button", {
            cls: "finenotes-x-erasersize",
            attr: { "aria-label": `${control.label} ${label}`, title: label },
          });
    if (control.appearance !== "stroke") {
      button.append(circle(parent.ownerDocument, size, initial.stops));
      button.addEventListener("click", pick);
    }
    presets.set(size, button);
  }
  range.addEventListener("input", () => {
    const state = validSizes(control, context);
    if (!state) return;
    const value = state.stops[Number(range.value)];
    if (value !== undefined) changed(context, control.change, value, show);
  });
  reset.addEventListener("click", () =>
    changed(context, control.change, initial.defaultValue, show),
  );
  if (field) {
    const panel = parent.closest<HTMLElement>(".finenotes-x-popover");
    if (panel) {
      const keyboard = new DialogKeyboard(panel);
      keyboard.watch(field, head);
      context.cleanup?.(() => keyboard.end());
    }
    const typed = (): void => {
      const width = widthFromMm(field.value);
      field.toggleClass("is-invalid", width === null);
      if (width !== null) {
        changed(context, control.change, width, show);
        field.value = mmText(Math.max(width, validSizes(control, context)?.stroke?.floor ?? 0));
      }
    };
    field.addEventListener("change", typed);
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        typed();
      }
    });
  }
  show();
  context.watch?.(show);
}

export function renderSwitchMenu(
  parent: HTMLElement,
  control: SwitchMenu,
  context: ToolControlContext,
): void {
  const read = (): string | undefined =>
    context.guard(() => {
      const current = control.read();
      if (
        current !== control.fallback.id &&
        !control.choices.some((choice) => choice.id === current)
      )
        throw new Error(`Unknown choice in switch menu "${control.id}"`);
      return current;
    })();
  if (control.presentation === "list" || !context.openSubmenu) {
    parent.createDiv({ cls: "finenotes-x-popover-label", text: control.heading });
    const list = parent.createDiv({ cls: "finenotes-x-switch-list" });
    const buttons = control.choices.map((choice) => {
      const row = list.createEl("button", {
        cls: "finenotes-x-switch-row clickable-icon",
        attr: { role: "switch", "aria-label": choice.label },
      });
      row.createSpan({ cls: "finenotes-x-switch-label", text: choice.label });
      row.createSpan({ cls: "finenotes-x-switch" }).createSpan({ cls: "finenotes-x-switch-thumb" });
      row.addEventListener("click", () => {
        const current = read();
        if (current === undefined) return;
        const next = current === choice.id ? control.fallback.id : choice.id;
        changed(context, control.change, next, update);
      });
      return { row, choice };
    });
    const update = (): void => {
      const current = read();
      if (current === undefined) return;
      for (const { row, choice } of buttons) {
        row.toggleClass("is-on", current === choice.id);
        row.setAttribute("aria-checked", String(current === choice.id));
      }
    };
    update();
    if (control.hint) parent.createDiv({ cls: "finenotes-x-popover-hint", text: control.hint });
    return;
  }
  const button = parent.createEl("button", {
    cls: "finenotes-x-erasermode finenotes-x-eraserfilter",
    attr: { "aria-haspopup": "dialog" },
  });
  const icon = button.createSpan({ cls: "finenotes-x-erasermode-icon" });
  const label = button.createSpan({ cls: "finenotes-x-eraserfilter-label" });
  const caret = button.createSpan({ cls: "finenotes-x-erasermode-caret" });
  setIcon(caret, "chevron-down");
  const update = (): void => {
    const current = read();
    if (current === undefined) return;
    const choice = control.choices.find((candidate) => candidate.id === current);
    const text = choice?.currentLabel ?? control.fallback.label;
    setIcon(icon, choice?.icon ?? control.fallback.icon);
    label.setText(text);
    button.toggleClass("is-filtered", !!choice);
    button.setAttribute("aria-label", `${control.label}: ${text}`);
  };
  update();
  button.addEventListener("click", () => {
    if (!context.openSubmenu) return;
    const child: SwitchMenu = {
      ...control,
      presentation: "list",
      change: (value) => {
        const result = control.change(value);
        if (result instanceof Promise) return result.then(update);
        update();
        return undefined;
      },
    };
    context.guard(context.openSubmenu)(button, control.heading, [child]);
  });
}

export function renderColorStrip(
  parent: HTMLElement,
  control: ColorStrip,
  context: ToolControlContext,
): void {
  const row = parent.createDiv({ cls: "finenotes-x-compact-color-row" });
  const strip = row.createEl("input", {
    cls: "finenotes-x-touch-color-strip",
    type: "range",
    attr: { min: "0", max: "359", "aria-label": control.label },
  });
  const swatches = Array.from({ length: 6 }, () => {
    const button = row.createEl("button", { cls: "finenotes-x-swatch" });
    const mark = button.createSpan({ cls: "finenotes-x-swatch-mark" });
    setIcon(mark, "chevron-down");
    return button;
  });
  const theme = row.createEl("button", {
    cls: "finenotes-x-swatch is-theme-ink",
    attr: { title: "Theme ink — fixed black or white" },
  });
  setIcon(theme.createSpan({ cls: "finenotes-x-swatch-mark" }), "chevron-down");
  const timers = parent.ownerDocument.defaultView ?? window;
  let hold: number | null = null;
  let held = false;
  const cancelHold = (): void => {
    if (hold !== null) timers.clearTimeout(hold);
    hold = null;
  };
  context.cleanup?.(cancelHold);
  const read = (): ReturnType<ColorStrip["read"]> | undefined =>
    context.guard(() => {
      const state = control.read();
      if (
        !hexToRgb(state.color) ||
        !hexToRgb(state.themeColor) ||
        state.swatches.some(
          (swatch) => !hexToRgb(swatch.color) || !Number.isInteger(swatch.slot) || swatch.slot < 0,
        )
      )
        throw new Error(`Invalid color strip "${control.id}"`);
      return state;
    })();
  const update = (): void => {
    const state = read();
    if (!state) return;
    const color = hexToRgb(state.color);
    if (!color) return;
    if (parent.ownerDocument.activeElement !== strip)
      strip.value = String(Math.round(rgbToHsv(color).h));
    for (const [index, button] of swatches.entries()) {
      const swatch = state.swatches[index];
      button.toggle(!!swatch);
      if (!swatch) continue;
      button.setCssStyles({ backgroundColor: swatch.color });
      button.setCssProps({ "--gob-swatch-mark": contrastMark(swatch.color) });
      button.setAttribute("aria-label", swatch.color);
      button.setAttribute(
        "title",
        state.canPin
          ? `${swatch.color}; hold to ${swatch.locked ? "unlock" : "lock"}`
          : swatch.color,
      );
      button.toggleClass("is-locked", swatch.locked);
      button.toggleClass("is-active", sameColor(swatch.color, state.color));
    }
    theme.setCssStyles({ backgroundColor: state.themeColor });
    theme.setCssProps({ "--gob-swatch-mark": contrastMark(state.themeColor) });
    theme.setAttribute(
      "aria-label",
      `Theme ink: ${state.themeColor === "#ffffff" ? "white" : "black"}`,
    );
    theme.toggleClass("is-active", sameColor(state.themeColor, state.color));
  };
  strip.addEventListener("input", () => {
    const color = rgbToHex(hsvToRgb({ h: Number(strip.value), s: 1, v: 1 }));
    strip.setAttribute("aria-valuetext", color);
  });
  strip.addEventListener("change", () =>
    changed(
      context,
      control.change,
      rgbToHex(hsvToRgb({ h: Number(strip.value), s: 1, v: 1 })),
      update,
    ),
  );
  swatches.forEach((button, index) => {
    button.addEventListener("click", () => {
      const swatch = read()?.swatches[index];
      if (held) held = false;
      else if (swatch) changed(context, control.change, swatch.color, update);
    });
    button.addEventListener("pointerdown", () => {
      const state = read();
      const swatch = state?.swatches[index];
      if (!swatch || !state.canPin) return;
      held = false;
      cancelHold();
      hold = timers.setTimeout(() => {
        hold = null;
        held = true;
        const result = context.guard(control.pin)(swatch.slot, swatch.locked ? null : swatch.color);
        const finish = (): void => {
          update();
          context.refresh?.();
        };
        if (result instanceof Promise) void result.then(finish);
        else finish();
      }, 650);
    });
    for (const event of ["pointerup", "pointercancel", "pointerleave"])
      button.addEventListener(event, cancelHold);
  });
  theme.addEventListener("click", () => {
    const state = read();
    if (state) changed(context, control.change, state.themeColor, update);
  });
  update();
  context.watch?.(update);
}

export function renderGraphicChoices(
  parent: HTMLElement,
  control: GraphicChoices,
  context: ToolControlContext,
): void {
  parent.createDiv({ cls: "finenotes-x-popover-label", text: control.label });
  const list = parent.createDiv({ cls: "finenotes-x-plugin-graphic-choices" });
  const update = (): void => {
    const state = context.guard(control.read)();
    if (!state) return;
    list.empty();
    if (!state.choices.length && control.emptyText)
      list.createDiv({ cls: "finenotes-x-popover-hint", text: control.emptyText });
    for (const choice of state.choices) {
      const active =
        typeof state.selected === "string"
          ? choice.id === state.selected
          : (state.selected?.includes(choice.id) ?? false);
      const button = list.createEl("button", {
        cls: "finenotes-x-wide finenotes-x-pen-row",
        attr: { "aria-label": choice.label, "aria-pressed": String(active) },
      });
      button.append(penGlyph(choice.style, choice.color, parent.ownerDocument));
      button.createSpan({ cls: "finenotes-x-saved-pen-label", text: choice.label });
      if (choice.shortcut)
        button.createEl("kbd", { cls: "finenotes-x-saved-pen-key", text: choice.shortcut });
      button.toggleClass("is-active", active);
      button.addEventListener("click", () =>
        changed(context, control.change, choice.id, () => {
          if (control.closeOnChange) context.close?.();
          else update();
        }),
      );
    }
  };
  update();
  context.watch?.(update);
}

export function renderCompactToggle(
  parent: HTMLElement,
  control: ToggleControl,
  context: ToolControlContext,
): void {
  const icon = control.presentation === "icon";
  const button = parent.createEl("button", {
    cls: icon
      ? "finenotes-x-shape finenotes-x-pen-autoshape clickable-icon"
      : "finenotes-x-switch-row clickable-icon",
    attr: icon ? {} : { role: "switch" },
  });
  if (icon) {
    if (control.icon === "shape-auto") button.append(shapeGlyph("auto", parent.ownerDocument));
    else if (control.icon) setIcon(button, control.icon);
  } else {
    button.createSpan({ cls: "finenotes-x-switch-label", text: control.label });
    button
      .createSpan({ cls: "finenotes-x-switch" })
      .createSpan({ cls: "finenotes-x-switch-thumb" });
  }
  const update = (): void => {
    const value = context.guard(control.read)();
    if (value === undefined) return;
    const disabled = control.disabled ? context.guard(control.disabled)() : false;
    button.disabled = disabled !== false;
    button.toggleClass(icon ? "is-active" : "is-on", value);
    button.setAttribute(
      "aria-label",
      icon ? `${control.label}: ${value ? "on" : "off"}` : control.label,
    );
    button.setAttribute(icon ? "aria-pressed" : "aria-checked", String(value));
  };
  button.addEventListener("click", () => {
    const value = context.guard(control.read)();
    if (value !== undefined) changed(context, control.change, !value, update);
  });
  update();
  context.watch?.(update);
}

export function renderCompactNumber(
  parent: HTMLElement,
  control: NumberControl,
  context: ToolControlContext,
): void {
  const degree = control.presentation === "degree";
  const head = parent.createDiv({
    cls: degree ? "finenotes-x-degree-row" : "finenotes-x-width-head",
  });
  head.createSpan({ cls: degree ? "" : "finenotes-x-popover-label", text: control.label });
  const readout = head.createEl("output", { cls: degree ? "" : "finenotes-x-width-readout" });
  const slider = degree ? head : parent.createDiv({ cls: "finenotes-x-width-slider" });
  const range = slider.createEl("input", {
    cls: degree ? "" : "finenotes-x-width-range",
    type: "range",
    attr: {
      min: String(control.min),
      max: String(control.max),
      step: String(control.step),
      "aria-label": control.ariaLabel ?? control.label,
    },
  });
  const show = (value: number): void => {
    range.value = String(value);
    readout.setText(`${value}${control.suffix ?? ""}`);
    range.setAttribute("aria-valuetext", `${value}${control.suffix ?? ""}`);
    if (!degree) syncRangeFill(range);
  };
  const update = (): void => {
    const value = context.guard(control.read)();
    if (value === undefined) return;
    const disabled = control.disabled ? context.guard(control.disabled)() : false;
    range.disabled = disabled !== false;
    show(value);
  };
  range.addEventListener("input", () => {
    const value = Number(range.value);
    if (control.commit === "change") show(value);
    else changed(context, control.change, value, update);
  });
  if (control.commit === "change")
    range.addEventListener("change", () =>
      changed(context, control.change, Number(range.value), update),
    );
  if (control.hint) parent.createDiv({ cls: "finenotes-x-popover-hint", text: control.hint });
  update();
  context.watch?.(update);
}
