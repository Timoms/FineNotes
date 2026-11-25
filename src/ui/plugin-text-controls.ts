import { setIcon } from "obsidian";
import { TEXT_FONT_STACKS } from "../model/document";
import type { Control, TextMenuGraphic } from "../sdk";
import { syncRangeFill } from "../view/range-fill";
import type { ToolControlContext } from "./plugin-tool-controls";
import { outlinedGlyph } from "./tool-graphics";

type Options = Extract<Control, { kind: "option-choices" }>;
type PreviewSize = Extract<Control, { kind: "preview-size" }>;
type Submenu = Extract<Control, { kind: "submenu" }>;
type Graphic = NonNullable<Options["choices"][number]["graphic"]>;

function optionGraphic(graphic: Graphic, document: Document): SVGElement {
  return outlinedGlyph(document, (add) => {
    switch (graphic.kind) {
      case "alignment": {
        const align = graphic.value;
        const widths = align === "justify" ? [16, 16, 16, 9] : [16, 10, 16, 12];
        widths.forEach((width, index) => {
          const x = align === "right" ? 20 - width : align === "center" ? 12 - width / 2 : 4;
          add("path", { d: `M${x} ${6 + index * 4}h${width}` });
        });
        return;
      }
      case "border-width":
        if (graphic.value === null) {
          add("rect", { x: "4", y: "4", width: "16", height: "16", rx: "2.5" });
          add("path", { d: "M6.5 6.5l11 11" });
        } else
          add("path", { d: "M4 12h16", "stroke-width": String(Math.min(5, 0.8 + graphic.value)) });
        return;
      case "corner": {
        const radius = Math.min(12, graphic.value * 0.5);
        add("path", {
          d:
            radius > 0
              ? `M5 19V${5 + radius}a${radius} ${radius} 0 0 1 ${radius} -${radius}H19`
              : "M5 19V5H19",
        });
        return;
      }
      case "list":
        add("path", { d: "M10 6h10M10 12h10M10 18h10" });
        if (graphic.value === "bullet") {
          for (const y of [6, 12, 18])
            add("circle", {
              cx: "5",
              cy: String(y),
              r: "1.3",
              fill: "currentColor",
              stroke: "none",
            });
        } else if (graphic.value === "task") {
          for (const y of [6, 12, 18])
            add("rect", { x: "2.6", y: String(y - 2.4), width: "4.8", height: "4.8", rx: "1" });
          add("path", { d: "M3.6 6l1.1 1.1 1.9-2.2", "stroke-width": "1.3" });
        } else {
          add("path", { d: "M4.2 4.6 5.4 4v4", "stroke-width": "1.4" });
          add("path", { d: "M4 10.6c.4-.6 1.8-.8 2 .1.2.8-2 1.8-2 3h2.2", "stroke-width": "1.4" });
          add("path", {
            d: "M4 16.4c.5-.6 2.1-.6 2 .5-.1.6-.8.7-1.2.7.6 0 1.4.2 1.3.9-.1 1-1.6 1-2.1.4",
            "stroke-width": "1.4",
          });
        }
    }
  });
}

function drawTrigger(button: HTMLElement, graphic: TextMenuGraphic): void {
  const document = button.ownerDocument;
  button.empty();
  for (const name of ["drop", "preset", "size", "font", "color", "format", "glyph", "on"])
    button.removeClass(`is-${name}`);
  switch (graphic.kind) {
    case "preset":
    case "size":
    case "font": {
      button.addClass("is-drop", `is-${graphic.kind}`);
      const label = button.createSpan({ cls: "finenotes-x-text-drop-label", text: graphic.value });
      if (graphic.kind === "font")
        label.setCssStyles({ fontFamily: TEXT_FONT_STACKS[graphic.font] });
      break;
    }
    case "color":
      button.addClass("is-color");
      button
        .createSpan({ cls: "finenotes-x-text-disc" })
        .setCssStyles({ background: graphic.color });
      break;
    case "format":
      button.addClass("is-format");
      button.createSpan({ cls: "finenotes-x-text-b", text: "B" });
      button.createSpan({ cls: "finenotes-x-text-i", text: "I" });
      button.toggleClass("is-on", graphic.active);
      return;
    case "alignment":
      button.addClass("is-glyph");
      button.append(optionGraphic(graphic, document));
      return;
    case "list":
      button.addClass("is-glyph");
      button.append(optionGraphic({ kind: "list", value: "bullet" }, document));
      return;
    case "spacing":
      button.addClass("is-glyph");
      button.append(
        outlinedGlyph(document, (add) => {
          add("path", { d: "M6 4v16M3.5 6.5 6 4l2.5 2.5M3.5 17.5 6 20l2.5-2.5" });
          add("path", { d: "M11 6h9M11 12h9M11 18h9" });
        }),
      );
      return;
    case "fill":
      button.addClass("is-glyph");
      button.append(
        outlinedGlyph(document, (add) => {
          add("rect", {
            x: "4",
            y: "4",
            width: "16",
            height: "16",
            rx: "2.5",
            ...(graphic.color ? { fill: graphic.color } : {}),
          });
          if (!graphic.color) add("path", { d: "M6.5 6.5l11 11" });
        }),
      );
      return;
    case "border":
      button.addClass("is-glyph");
      button.append(
        outlinedGlyph(document, (add) => {
          const border = graphic.border;
          add("rect", {
            x: "4.5",
            y: "4.5",
            width: "15",
            height: "15",
            rx: graphic.rounded ? "4.5" : "0.5",
            "stroke-width": (border ? Math.min(3.2, 1.2 + border.width * 0.5) : 1.6).toFixed(1),
            ...(border ? { stroke: border.color } : { "stroke-dasharray": "1.5 2.6" }),
          });
        }),
      );
      return;
  }
  setIcon(button.createSpan({ cls: "finenotes-x-text-caret" }), "chevron-down");
}

export function renderTextMenuTrigger(
  parent: HTMLElement,
  control: Submenu,
  context: ToolControlContext,
): void {
  const button = parent.createEl("button", {
    cls: "finenotes-x-text-control clickable-icon",
    attr: { "aria-label": control.label, title: control.label, "aria-haspopup": "dialog" },
  });
  const update = (): void => {
    const graphic = control.textGraphic && context.guard(control.textGraphic)();
    if (!graphic) {
      button.disabled = true;
      return;
    }
    const label = control.heading ? context.guard(control.heading)() : control.label;
    button.disabled = "disabled" in graphic && graphic.disabled === true;
    button.setAttribute("aria-label", label ?? control.label);
    button.setAttribute("title", label ?? control.label);
    drawTrigger(button, graphic);
  };
  update();
  context.watch?.(update);
  button.addEventListener("click", () => {
    if (context.openSubmenu)
      context.guard(context.openSubmenu)(button, control.label, control.children);
  });
}

export function renderOptionChoices(
  parent: HTMLElement,
  control: Options,
  context: ToolControlContext,
): void {
  parent.addClass("finenotes-x-text-popover");
  parent.createDiv({ cls: "finenotes-x-popover-label", text: control.label });
  const list = parent.createDiv({
    cls:
      control.layout === "presets"
        ? "finenotes-x-text-presets"
        : control.layout === "grid"
          ? "finenotes-x-text-grid"
          : control.layout === "row"
            ? "finenotes-x-text-row"
            : "finenotes-x-plugin-option-list",
  });
  const buttons = control.choices.map((choice) => {
    const button = list.createEl("button", {
      cls:
        control.layout === "presets"
          ? "finenotes-x-text-preset clickable-icon"
          : `finenotes-x-text-option clickable-icon ${control.layout === "list" ? "is-wide" : control.layout === "grid" ? "is-size" : "is-flag"} is-${choice.id}`,
      attr: { "aria-label": choice.label, title: choice.label },
    });
    if (choice.graphic) button.append(optionGraphic(choice.graphic, parent.ownerDocument));
    else button.setText(choice.text ?? choice.label);
    if (choice.font) button.setCssStyles({ fontFamily: TEXT_FONT_STACKS[choice.font] });
    if (choice.sample) {
      const style = choice.sample;
      button.setCssStyles({
        fontFamily: TEXT_FONT_STACKS[style.font ?? "sans"],
        fontSize: `${Math.min(26, Math.max(12, style.fontSize * 0.7))}px`,
        fontWeight: style.bold ? "700" : "400",
        fontStyle: style.italic ? "italic" : "normal",
        textTransform: style.caps ? "uppercase" : "none",
        letterSpacing: style.caps ? "0.06em" : "normal",
      });
    }
    button.addEventListener("click", () => {
      context.guard(control.change)(choice.id);
      if (control.closeOnChange) context.close?.();
      else update();
      context.refresh?.();
    });
    return { button, choice };
  });
  const update = (): void => {
    const selected = context.guard(() => {
      const value = control.read();
      if (!Array.isArray(value)) throw new Error(`Invalid choices state "${control.id}"`);
      return value.map((id: unknown) => {
        if (typeof id !== "string") throw new Error(`Invalid choices state "${control.id}"`);
        return id;
      });
    })();
    if (!selected) return;
    for (const { button, choice } of buttons) {
      const active = selected.includes(choice.id);
      button.toggleClass("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    }
  };
  update();
  context.watch?.(update);
}

export function renderPreviewSize(
  parent: HTMLElement,
  control: PreviewSize,
  context: ToolControlContext,
): void {
  const head = parent.createDiv({ cls: "finenotes-x-width-head" });
  head.createDiv({ cls: "finenotes-x-popover-label", text: control.label });
  const readout = head.createDiv({ cls: "finenotes-x-text-size-readout" });
  const slider = parent.createDiv({ cls: "finenotes-x-width-slider finenotes-x-text-size-slider" });
  const range = slider.createEl("input", {
    cls: "finenotes-x-width-range",
    type: "range",
    attr: { "aria-label": control.label },
  });
  range.min = "0";
  range.max = String(control.steps);
  range.step = "1";
  let previewing = false;
  const value = (): number =>
    Math.round(
      control.min * (control.max / control.min) ** (Number(range.value) / control.steps) * 10,
    ) / 10;
  const show = (size: number): void => {
    readout.setText(String(size));
    range.setAttribute("aria-valuetext", String(size));
    syncRangeFill(range);
  };
  const update = (): void => {
    if (previewing) return;
    const size = context.guard(control.read)();
    if (size === undefined) return;
    range.value = String(
      Math.round(
        (Math.log(size / control.min) / Math.log(control.max / control.min)) * control.steps,
      ),
    );
    show(size);
  };
  const preview = (): void => {
    previewing = true;
    const size = value();
    show(size);
    context.guard(control.preview)(size);
  };
  const commit = (): void => {
    const size = value();
    previewing = false;
    context.guard(control.preview)(null);
    if (size !== context.guard(control.read)()) context.guard(control.change)(size);
    context.refresh?.();
  };
  const cancel = (): void => {
    if (!previewing) return;
    previewing = false;
    context.guard(control.preview)(null);
    update();
  };
  // Native range focus would blur the textarea and discard its caret.
  let pointer: number | null = null;
  const slide = (event: PointerEvent): void => {
    const bounds = range.getBoundingClientRect();
    if (bounds.width <= 0) return;
    const direction = range.ownerDocument.defaultView?.getComputedStyle(range).direction;
    const fraction = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width));
    range.value = String(
      Math.round((direction === "rtl" ? 1 - fraction : fraction) * control.steps),
    );
    preview();
  };
  range.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || event.isPrimary === false) return;
    event.preventDefault();
    pointer = event.pointerId;
    range.setPointerCapture(pointer);
    slide(event);
  });
  range.addEventListener("pointermove", (event) => {
    if (event.pointerId === pointer) slide(event);
  });
  range.addEventListener("pointerup", (event) => {
    if (event.pointerId !== pointer) return;
    slide(event);
    pointer = null;
    range.releasePointerCapture(event.pointerId);
    commit();
  });
  for (const name of ["pointercancel", "lostpointercapture"])
    range.addEventListener(name, () => {
      pointer = null;
      cancel();
    });
  range.addEventListener("input", preview);
  range.addEventListener("change", commit);
  range.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancel();
  });
  context.cleanup?.(() => {
    if (previewing) context.guard(control.preview)(null);
  });
  update();
  context.watch?.(update);
}
