import { type App, type Component, MarkdownRenderer, Modal, Setting, setIcon } from "obsidian";
import type { Control, Disposable, HostMount } from "../sdk/types";
import type { DialogPort, GuardedCall } from "../plugin-host/ui";
import { instrumentGraphic } from "./instrument-graphic";
import { lassoGraphic } from "./lasso-graphic";
import {
  renderColorStrip,
  renderCompactNumber,
  renderCompactToggle,
  renderGraphicChoices,
  renderSizePicker,
  renderSwitchMenu,
} from "./plugin-tool-controls";
import { penGlyph } from "../view/pen-glyph-svg";
import { ContentsTitleModal } from "../view/contents-title-modal";
import {
  renderColorPickerControl,
  renderGridSize,
  renderShapePresets,
  renderShapeStyleChoices,
} from "./plugin-shape-controls";
import { shapeStyleGlyph } from "./tool-graphics";
import {
  renderOptionChoices,
  renderPreviewSize,
  renderTextMenuTrigger,
} from "./plugin-text-controls";
import { renderPickerControl } from "./plugin-picker-controls";
import { renderColorMixer } from "../view/color-picker";

type ChoiceGraphic = Extract<Control, { kind: "choice-cards" }>["choices"][number]["graphic"];

function choiceGraphic(document: Document, graphic: ChoiceGraphic): SVGElement {
  switch (graphic) {
    case "selection-rect":
      return lassoGraphic(document, "rect");
    case "selection-freehand":
      return lassoGraphic(document, "freehand");
    case "selection-lines":
      return lassoGraphic(document, "lines");
    case "selection-single":
      return lassoGraphic(document, "single");
    default:
      return instrumentGraphic(document, graphic);
  }
}

/**
 * A dialog a plugin asked for: a title and host-drawn controls. Every
 * control is an Obsidian setting row, like the settings tab, so plugin
 * dialogs look like the rest of FineNotes. `owner` keeps rendered markdown's
 * children (embeds, links) alive; the plugin passes itself.
 */
export class PluginDialogModal extends Modal {
  /** What plugin-drawn content asked to run when the dialog closes. */
  private readonly cleanups: Array<() => void> = [];

  constructor(
    app: App,
    private readonly owner: Component,
    private readonly title: string,
    private readonly controls: readonly Control[],
    private readonly guard: GuardedCall,
    private readonly closed: () => void,
    private readonly width: "normal" | "wide" = "normal",
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.title);
    this.modalEl.addClass("finenotes-x-dialog", "finenotes-x-plugin-dialog");
    if (this.width === "wide") this.modalEl.addClass("is-wide");
    renderControls(this.contentEl, this.controls, {
      app: this.app,
      owner: this.owner,
      guard: this.guard,
      close: () => this.close(),
      cleanup: (dispose) => this.cleanups.push(dispose),
    });
  }

  override onClose(): void {
    runCleanups(this.cleanups.splice(0));
    this.contentEl.empty();
    this.closed();
  }
}

/** Opens {@link PluginDialogModal}s for the plugin host. */
export function obsidianDialogs(app: App, owner: Component): DialogPort {
  return {
    open: ({ title, controls, width, guard, closed }): Disposable => {
      const modal = new PluginDialogModal(app, owner, title, controls, guard, closed, width);
      modal.open();
      return { dispose: () => modal.close() };
    },
    openContentsTitle: ({ index, current, section, submit, closed }): Disposable => {
      const modal = new ContentsTitleModal(app, index, current, submit, section, closed);
      modal.open();
      return { dispose: () => modal.close() };
    },
  };
}

/** Run every cleanup, even when one throws; a throw is logged. */
function runCleanups(cleanups: readonly (() => void)[]): void {
  for (const cleanup of cleanups) {
    try {
      cleanup();
    } catch (error) {
      console.error("FolioWorks: a plugin panel cleanup failed", error);
    }
  }
}

/**
 * Lend the plugin an element of the panel. Its cleanups run when the panel
 * closes, whether or not the plugin still runs.
 */
function renderMount(
  parent: HTMLElement,
  control: Extract<Control, { kind: "mount" }>,
  context: RenderContext,
): void {
  const element = parent.createDiv({ cls: "finenotes-x-plugin-mount" });
  const mount: HostMount = {
    element,
    overlay: context.overlayHost ?? parent,
    icon: (el, name) => setIcon(el, name),
    colorMixer: (el, initial, use) =>
      renderColorMixer(el, initial, (color) => context.guard(use)(color.toLowerCase())),
    close: () => context.close?.(),
    onClose: (cleanup) => {
      if (!context.cleanup) throw new Error("This panel cannot run cleanups");
      context.cleanup(() => runCleanups([cleanup]));
    },
    guard:
      (handler) =>
      (...args) => {
        void context.guard(handler)(...args);
      },
    refresh: () => context.refresh?.(),
  };
  context.guard(control.render)(mount);
}

interface RenderContext {
  overlayHost?: HTMLElement;
  app: App;
  owner: Component;
  guard: GuardedCall;
  openSubmenu?: (anchor: HTMLElement, label: string, controls: readonly Control[]) => void;
  close?: () => void;
  watch?: (update: () => void) => void;
  refresh?: () => void;
  cleanup?: (dispose: () => void) => void;
}

/** Draw `controls` into `parent`, one setting row each; groups become headed sections. */
export function renderControls(
  parent: HTMLElement,
  controls: readonly Control[],
  context: RenderContext,
): void {
  for (const control of controls) renderControl(parent, control, context);
}

function renderControl(parent: HTMLElement, control: Control, context: RenderContext): void {
  const { guard } = context;
  switch (control.kind) {
    case "preview-choices":
    case "swatches":
    case "menu-list":
      renderPickerControl(parent, control, context);
      return;
    case "mount":
      renderMount(parent, control, context);
      return;
    case "markdown": {
      const body = parent.createDiv({ cls: "finenotes-x-plugin-markdown" });
      void MarkdownRenderer.render(context.app, control.markdown, body, "", context.owner);
      return;
    }
    case "group": {
      if (control.presentation === "switch-list") {
        const list = parent.createDiv({ cls: "finenotes-x-switch-list" });
        renderControls(list, control.children, context);
      } else if (control.presentation === "toolbar-row") {
        const row = parent.createDiv({ cls: "finenotes-x-plugin-toolbar-row" });
        renderControls(row, control.children, context);
      } else {
        new Setting(parent).setName(control.label).setHeading();
        renderControls(parent, control.children, context);
      }
      return;
    }
    case "submenu": {
      if (!context.openSubmenu) {
        const section = parent.createEl("details");
        section.createEl("summary", { text: control.label });
        renderControls(section, control.children, context);
        return;
      }
      const openSubmenu = context.openSubmenu;
      if (control.presentation === "text") {
        renderTextMenuTrigger(parent, control, context);
        return;
      }
      if (control.presentation) {
        const button = parent.createEl("button", {
          cls:
            control.presentation === "pen"
              ? "finenotes-x-pentype"
              : control.presentation === "shape-style"
                ? "finenotes-x-shape-style clickable-icon"
                : control.presentation === "icon"
                  ? "finenotes-x-saved-pens clickable-icon"
                  : "finenotes-x-wide finenotes-x-popover-link clickable-icon",
          attr: { "aria-label": control.label, title: control.label, "aria-haspopup": "dialog" },
        });
        if (control.presentation === "link") {
          const name = button.createSpan({ cls: "finenotes-x-popover-link-name" });
          if (control.icon)
            setIcon(name.createSpan({ cls: "finenotes-x-popover-link-icon" }), control.icon);
          name.createSpan({ text: control.label });
          setIcon(button.createSpan({ cls: "finenotes-x-popover-link-icon" }), "chevron-right");
        } else if (control.presentation === "icon" && control.icon) setIcon(button, control.icon);
        const update = (): void => {
          if (control.presentation === "shape-style") {
            const graphic = control.shapeGraphic && guard(control.shapeGraphic)();
            if (!graphic) return;
            button.empty();
            button.append(shapeStyleGlyph(graphic.style, graphic.color, parent.ownerDocument));
            setIcon(button.createSpan({ cls: "finenotes-x-text-caret" }), "chevron-down");
            return;
          }
          if (control.presentation !== "pen") return;
          const graphic = control.graphic && guard(control.graphic)();
          if (!graphic) return;
          button.empty();
          button.append(penGlyph(graphic.style, graphic.color, parent.ownerDocument));
          setIcon(button.createSpan({ cls: "finenotes-x-text-caret" }), "chevron-down");
          button.setAttribute("aria-label", `${graphic.label} options`);
          button.setAttribute("title", `${graphic.label} options`);
        };
        update();
        context.watch?.(update);
        button.addEventListener("click", () => {
          const heading = control.heading ? guard(control.heading)() : control.label;
          if (heading !== undefined) guard(openSubmenu)(button, heading, control.children);
        });
        return;
      }
      new Setting(parent).addButton((button) => {
        button.setButtonText(control.label);
        button.buttonEl.setAttribute("aria-haspopup", "dialog");
        button.onClick(() => guard(openSubmenu)(button.buttonEl, control.label, control.children));
      });
      return;
    }
    case "action": {
      if (control.presentation === "link") {
        const button = parent.createEl("button", {
          cls: "finenotes-x-wide finenotes-x-popover-link clickable-icon",
        });
        const label = button.createSpan({ text: control.label });
        if (control.icon)
          setIcon(button.createSpan({ cls: "finenotes-x-popover-link-icon" }), control.icon);
        const update = (): void => {
          const state = control.state ? guard(control.state)() : null;
          if (control.state && !state) {
            button.disabled = true;
            return;
          }
          label.setText(state?.label ?? control.label);
          button.disabled = state?.disabled ?? false;
        };
        button.addEventListener("click", () => {
          const result = guard(control.run)();
          if (control.closeOnRun) context.close?.();
          const finish = (): void => {
            update();
            context.refresh?.();
          };
          if (result instanceof Promise) void result.then(finish);
          else finish();
        });
        update();
        context.watch?.(update);
        return;
      }
      if (control.icon) {
        const button = parent.createEl("button", {
          cls: "finenotes-x-icon-action",
          attr: { "aria-label": control.label, title: control.label },
        });
        setIcon(button, control.icon);
        const update = (): void => {
          button.disabled = control.disabled ? guard(control.disabled)() !== false : false;
        };
        update();
        context.watch?.(update);
        button.addEventListener("click", () => {
          void guard(control.run)();
          if (control.closeOnRun) context.close?.();
          context.refresh?.();
        });
        return;
      }
      new Setting(parent).addButton((button) =>
        button.setButtonText(control.label).onClick(() => {
          void guard(control.run)();
          if (control.closeOnRun) context.close?.();
        }),
      );
      return;
    }
    case "note":
      if (control.icon) {
        const note = parent.createDiv({ cls: "finenotes-x-note-with-icon" });
        const icon = note.createSpan({ cls: "finenotes-x-note-icon" });
        icon.toggleClass("is-danger", control.tone === "danger");
        setIcon(icon, control.icon);
        note.createSpan({ text: control.text });
      } else parent.createDiv({ cls: "finenotes-x-popover-label", text: control.text });
      return;
    case "choice-cards": {
      parent.createDiv({ cls: "finenotes-x-popover-label", text: control.label });
      const cards = parent.createDiv({
        cls: control.showLabels ? "finenotes-x-lasso-types" : "finenotes-x-ruler-types",
      });
      const buttons = control.choices.map((choice) => {
        const button = cards.createEl("button", {
          cls: `${control.showLabels ? "finenotes-x-lasso-type" : "finenotes-x-ruler-type"} clickable-icon`,
          attr: { "aria-label": choice.label, title: choice.label },
        });
        button.append(choiceGraphic(parent.ownerDocument, choice.graphic));
        if (control.showLabels)
          button.createSpan({ cls: "finenotes-x-lasso-type-label", text: choice.label });
        button.addEventListener("click", () => {
          const result = guard(control.change)(choice.id);
          if (result instanceof Promise) void result.then(guard(update));
          else update();
        });
        return { button, choice };
      });
      const update = (): void => {
        const value = guard(control.read)();
        for (const { button, choice } of buttons) {
          const active = value === choice.id;
          button.toggleClass("is-active", active);
          button.setAttribute("aria-pressed", String(active));
        }
      };
      update();
      return;
    }
    case "size-picker":
      renderSizePicker(parent, control, context);
      return;
    case "color-strip":
      renderColorStrip(parent, control, context);
      return;
    case "graphic-choices":
      renderGraphicChoices(parent, control, context);
      return;
    case "shape-presets":
      renderShapePresets(parent, control, context);
      return;
    case "grid-size":
      renderGridSize(parent, control, context);
      return;
    case "color-picker":
      renderColorPickerControl(parent, control, context);
      return;
    case "shape-style-choices":
      renderShapeStyleChoices(parent, control, context);
      return;
    case "option-choices":
      renderOptionChoices(parent, control, context);
      return;
    case "preview-size":
      renderPreviewSize(parent, control, context);
      return;
    case "toolbar-label":
      parent.createDiv({ cls: "finenotes-x-tool-subheading", text: control.label ?? "" });
      return;
    case "divider":
      parent.createDiv({ cls: "finenotes-x-popover-divider" });
      return;
    case "switch-menu":
      renderSwitchMenu(parent, control, context);
      return;
    case "toggle": {
      if (control.presentation) {
        renderCompactToggle(parent, control, context);
        return;
      }
      const value = guard(control.read)() ?? false;
      new Setting(parent)
        .setName(control.label)
        .addToggle((toggle) =>
          toggle.setValue(value).onChange((next) => guard(control.change)(next)),
        );
      return;
    }
    case "number": {
      if (control.presentation) {
        renderCompactNumber(parent, control, context);
        return;
      }
      const value = guard(control.read)() ?? control.min;
      new Setting(parent).setName(control.label).addSlider((slider) =>
        slider
          .setLimits(control.min, control.max, control.step)
          .setValue(value)
          .onChange((next) => guard(control.change)(next)),
      );
      return;
    }
    case "text": {
      const value = guard(control.read)() ?? "";
      const setting = new Setting(parent).setName(control.label);
      if (control.hint) setting.setDesc(control.hint);
      setting.addText((text) => {
        text.setValue(value);
        if (control.placeholder) text.setPlaceholder(control.placeholder);
        if (control.commit === "change")
          text.inputEl.addEventListener(
            "change",
            () => void guard(control.change)(text.getValue()),
          );
        else text.onChange((next) => guard(control.change)(next));
      });
      return;
    }
    case "color": {
      const value = guard(control.read)() ?? "#000000";
      new Setting(parent)
        .setName(control.label)
        .addColorPicker((color) =>
          color.setValue(value).onChange((next) => guard(control.change)(next)),
        );
      return;
    }
    case "select": {
      const value = guard(control.read)() ?? "";
      if (control.compact) {
        const row = parent.createDiv({ cls: "finenotes-x-ruler-setting" });
        row.createSpan({ text: control.label });
        const select = row.createEl("select", {
          attr: { "aria-label": control.ariaLabel ?? control.label },
        });
        for (const choice of control.choices)
          select.createEl("option", { value: choice.id, text: choice.label });
        select.value = value;
        select.addEventListener("change", () => void guard(control.change)(select.value));
        return;
      }
      const setting = new Setting(parent).setName(control.label);
      if (control.hint) setting.setDesc(control.hint);
      setting.addDropdown((dropdown) => {
        for (const choice of control.choices) dropdown.addOption(choice.id, choice.label);
        dropdown.setValue(value).onChange((next) => guard(control.change)(next));
      });
      return;
    }
  }
}
