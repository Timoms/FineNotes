import { setIcon } from "obsidian";
import { sizeGlyphRadius } from "../model/eraser-sizes";
import { nearestStop } from "../model/pen-widths";
import type { GuardedCall } from "../plugin-host/ui";
import type { Control } from "../sdk";
import { syncRangeFill } from "../view/range-fill";

type SizeControl = Extract<Control, { kind: "size-picker" }>;
type SwitchMenu = Extract<Control, { kind: "switch-menu" }>;
const SVG_NS = "http://www.w3.org/2000/svg";

export interface ToolControlContext {
  guard: GuardedCall;
  openSubmenu?: (anchor: HTMLElement, label: string, controls: readonly Control[]) => void;
  close?: () => void;
}

function changed<T>(
  context: ToolControlContext,
  change: (value: T) => void | Promise<void>,
  value: T,
  update: () => void,
): void {
  const result = context.guard(change)(value);
  if (result instanceof Promise) void result.then(context.guard(update));
  else context.guard(update)();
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
      state.stops.some((value, index) => index > 0 && value <= state.stops[index - 1])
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
      const button = choices.createEl("button", {
        cls: "finenotes-x-erasersize",
        attr: {
          "aria-label": `${control.label} ${label}`,
          "aria-pressed": String(size === state.value),
        },
      });
      button.toggleClass("is-active", size === state.value);
      button.append(circle(parent.ownerDocument, size, state.stops));
      button.addEventListener("click", () => changed(context, control.change, size, refresh));
    }
  };
  refresh();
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
  const preview = parent.createDiv({
    cls: "finenotes-x-size-preview",
    attr: { "aria-hidden": "true" },
  });
  const ring = preview.createDiv({ cls: "finenotes-x-size-preview-eraser" });
  const row = parent.createDiv({ cls: "finenotes-x-sizes" });
  const presets = new Map<number, HTMLButtonElement>();
  const show = (): void => {
    const state = validSizes(control, context);
    if (!state) return;
    const label = context.guard(control.format)(state.value);
    if (label === undefined) return;
    readout.setText(label);
    range.max = String(state.stops.length - 1);
    range.value = String(nearestStop(state.stops, state.value));
    syncRangeFill(range);
    const diameter = `${Math.max(2, state.value * state.previewScale).toFixed(1)}px`;
    ring.setCssStyles({ width: diameter, height: diameter });
    for (const [size, button] of presets) button.toggleClass("is-active", size === state.value);
  };
  for (const size of initial.presets) {
    const label = context.guard(control.format)(size);
    if (label === undefined) return;
    const button = row.createEl("button", {
      cls: "finenotes-x-erasersize",
      attr: { "aria-label": `${control.label} ${label}`, title: label },
    });
    button.append(circle(parent.ownerDocument, size, initial.stops));
    button.addEventListener("click", () =>
      changed(context, control.change, size, () => {
        show();
        context.close?.();
      }),
    );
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
  show();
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
