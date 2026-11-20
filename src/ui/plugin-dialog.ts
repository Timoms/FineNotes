import { type App, type Component, MarkdownRenderer, Modal, Setting } from "obsidian";
import type { Control, Disposable } from "../sdk/types";
import type { DialogPort, GuardedCall } from "../plugin-host/ui";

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
  };
}

interface RenderContext {
  app: App;
  owner: Component;
  guard: GuardedCall;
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
    case "action": {
      new Setting(parent).addButton((button) =>
        button.setButtonText(control.label).onClick(() => guard(control.run)()),
      );
      return;
    }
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
      new Setting(parent).setName(control.label).addDropdown((dropdown) => {
        for (const choice of control.choices) dropdown.addOption(choice.id, choice.label);
        dropdown.setValue(value).onChange((next) => guard(control.change)(next));
      });
      return;
    }
  }
}
