import { type App, type Component, MarkdownRenderer, Modal, Setting, setIcon } from "obsidian";
import type { Control, Disposable } from "../sdk/types";
import type { DialogPort, GuardedCall } from "../plugin-host/ui";
import { instrumentGraphic } from "./instrument-graphic";
import { lassoGraphic } from "./lasso-graphic";
import { renderSizePicker, renderSwitchMenu } from "./plugin-tool-controls";
import { ContentsTitleModal } from "../view/contents-title-modal";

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
  constructor(
    app: App,
    private readonly owner: Component,
    private readonly title: string,
    private readonly controls: readonly Control[],
    private readonly guard: GuardedCall,
    private readonly closed: () => void,
  ) {
    super(app);
  }

  override onOpen(): void {
    this.titleEl.setText(this.title);
    this.modalEl.addClass("finenotes-x-dialog", "finenotes-x-plugin-dialog");
    renderControls(this.contentEl, this.controls, {
      app: this.app,
      owner: this.owner,
      guard: this.guard,
    });
  }

  override onClose(): void {
    this.contentEl.empty();
    this.closed();
  }
}

/** Opens {@link PluginDialogModal}s for the plugin host. */
export function obsidianDialogs(app: App, owner: Component): DialogPort {
  return {
    open: ({ title, controls, guard, closed }): Disposable => {
      const modal = new PluginDialogModal(app, owner, title, controls, guard, closed);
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

interface RenderContext {
  app: App;
  owner: Component;
  guard: GuardedCall;
  openSubmenu?: (anchor: HTMLElement, label: string, controls: readonly Control[]) => void;
  close?: () => void;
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
    case "markdown": {
      const body = parent.createDiv({ cls: "finenotes-x-plugin-markdown" });
      void MarkdownRenderer.render(context.app, control.markdown, body, "", context.owner);
      return;
    }
    case "group": {
      new Setting(parent).setName(control.label).setHeading();
      renderControls(parent, control.children, context);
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
      new Setting(parent).addButton((button) => {
        button.setButtonText(control.label);
        button.buttonEl.setAttribute("aria-haspopup", "dialog");
        button.onClick(() => guard(openSubmenu)(button.buttonEl, control.label, control.children));
      });
      return;
    }
    case "action": {
      if (control.icon) {
        const button = parent.createEl("button", {
          cls: "finenotes-x-icon-action",
          attr: { "aria-label": control.label, title: control.label },
        });
        setIcon(button, control.icon);
        button.addEventListener("click", () => {
          void guard(control.run)();
          if (control.closeOnRun) context.close?.();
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
    case "switch-menu":
      renderSwitchMenu(parent, control, context);
      return;
    case "toggle": {
      const value = guard(control.read)() ?? false;
      new Setting(parent)
        .setName(control.label)
        .addToggle((toggle) =>
          toggle.setValue(value).onChange((next) => guard(control.change)(next)),
        );
      return;
    }
    case "number": {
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
      new Setting(parent)
        .setName(control.label)
        .addText((text) => text.setValue(value).onChange((next) => guard(control.change)(next)));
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
      new Setting(parent).setName(control.label).addDropdown((dropdown) => {
        for (const choice of control.choices) dropdown.addOption(choice.id, choice.label);
        dropdown.setValue(value).onChange((next) => guard(control.change)(next));
      });
      return;
    }
  }
}
