import { setIcon } from "obsidian";
import type { Control } from "../sdk";
import type { ToolControlContext } from "./plugin-tool-controls";
import { StickerPicker } from "../view/sticker-modal";
import { StickyNotePicker } from "../view/sticky-note-picker";
import type { App } from "obsidian";

type PickerControl = Extract<
  Control,
  {
    kind:
      | "preview-choices"
      | "swatches"
      | "menu-list"
      | "sticker-picker"
      | "sticky-note-picker"
      | "symbol-grid";
  }
>;

/** Content only: anchoring, nesting, focus and dismissal belong to the shared expansion. */
export function renderPickerControl(
  parent: HTMLElement,
  control: PickerControl,
  context: ToolControlContext & { app: App; overlayHost?: HTMLElement },
): void {
  parent.addClass("finenotes-x-plugin-picker");
  const { guard } = context;
  const choose = <Args extends unknown[]>(
    callback: (...args: Args) => void | Promise<void>,
    ...args: Args
  ): void => {
    context.close?.();
    void guard(callback)(...args);
  };
  switch (control.kind) {
    case "preview-choices": {
      const read = guard(() => {
        const state = control.read();
        const ids = new Set<string>();
        const choices: unknown = state.choices;
        if (!Array.isArray(choices) || choices.length > 1000)
          throw new Error("Invalid preview choices");
        for (const choice of state.choices) {
          if (
            !choice ||
            typeof choice.id !== "string" ||
            !choice.id ||
            ids.has(choice.id) ||
            typeof choice.label !== "string" ||
            !choice.label.trim() ||
            typeof choice.image !== "string" ||
            !choice.image.startsWith("data:image/png;base64,")
          )
            throw new Error("Invalid preview choice");
          ids.add(choice.id);
        }
        return state;
      });
      const state = read();
      if (!state) return;
      const groups = new Map<string, HTMLElement>();
      const cards = state.choices.map((choice) => {
        const group = choice.group ?? "";
        let grid = groups.get(group);
        if (!grid) {
          if (group) parent.createDiv({ cls: "finenotes-x-coverpicker-heading", text: group });
          grid = parent.createDiv({
            cls: "finenotes-x-addpage-cards finenotes-x-plugin-previews",
            attr: { role: "group", "aria-label": group || control.label },
          });
          groups.set(group, grid);
        }
        const button = grid.createEl("button", {
          cls: "finenotes-x-template-card clickable-icon",
          attr: { "aria-label": choice.label },
        });
        const image = button.createEl("img", {
          cls: "finenotes-x-template-preview",
          attr: { src: choice.image, alt: "" },
        });
        button.createDiv({ cls: "finenotes-x-template-name", text: choice.label });
        if (choice.description)
          button.createDiv({ cls: "finenotes-x-template-sub", text: choice.description });
        button.addEventListener("click", () => {
          if (control.closeOnChange) choose(control.change, choice.id);
          else {
            guard(control.change)(choice.id);
            context.refresh?.();
          }
        });
        return { button, image, id: choice.id };
      });
      const update = (): void => {
        const next = read();
        if (!next) return;
        for (const card of cards) {
          const choice = next.choices.find((item) => item.id === card.id);
          card.button.disabled = !choice;
          card.button.toggleClass("is-selected", next.selected === card.id);
          card.button.setAttribute("aria-pressed", String(next.selected === card.id));
          if (choice && card.image.src !== choice.image) card.image.src = choice.image;
        }
      };
      update();
      context.watch?.(update);
      return;
    }
    case "swatches": {
      const row = parent.createDiv({
        cls: "finenotes-x-coverpicker-colors",
        attr: { role: "group", "aria-label": control.label },
      });
      const buttons = control.choices.map((choice) => {
        const button = row.createEl("button", {
          cls: "finenotes-x-cover-swatch clickable-icon",
          attr: { "aria-label": choice.label, title: choice.label },
        });
        button
          .createSpan({ cls: "finenotes-x-cover-swatch-dot" })
          .setCssStyles({ background: choice.color });
        button.addEventListener("click", () => {
          guard(control.change)(choice.color);
          context.refresh?.();
        });
        return { button, color: choice.color };
      });
      const update = (): void => {
        const color = guard(control.read)();
        for (const item of buttons) {
          const selected = item.color.toLowerCase() === color?.toLowerCase();
          item.button.toggleClass("is-selected", selected);
          item.button.setAttribute("aria-pressed", String(selected));
        }
      };
      update();
      context.watch?.(update);
      return;
    }
    case "menu-list": {
      const menu = parent.createDiv({
        cls: "finenotes-x-plugin-menu-list finenotes-x-aimenu",
        attr: { role: "menu", "aria-label": control.label },
      });
      for (const group of control.groups) {
        let body = menu;
        if (group.folded) {
          const details = menu.createEl("details", { cls: "finenotes-x-plugin-menu-fold" });
          details.createEl("summary", { text: group.label ?? control.label });
          if (group.description)
            details.createDiv({ cls: "finenotes-x-aimenu-reason", text: group.description });
          body = details.createDiv();
        } else if (group.label) {
          const heading = menu.createDiv({ cls: "finenotes-x-aimenu-heading", text: group.label });
          if (group.badge) heading.createSpan({ cls: "finenotes-x-beta-tag", text: group.badge });
        }
        let divider = false;
        for (const item of group.items) {
          if (item.footer && !divider) {
            body.createDiv({ cls: "finenotes-x-addpage-divider" });
            divider = true;
          }
          const toggle = item.on !== undefined;
          const button = body.createEl("button", {
            cls: `finenotes-x-addpage-row finenotes-x-aimenu-row clickable-icon${toggle ? " finenotes-x-switch-row" : ""}`,
            attr: {
              role: toggle ? "menuitemcheckbox" : "menuitem",
              "aria-label":
                !item.enabled && item.reason ? `${item.label} — ${item.reason}` : item.label,
            },
          });
          setIcon(button.createSpan({ cls: "finenotes-x-addpage-row-icon" }), item.icon);
          const text = button.createSpan({ cls: "finenotes-x-aimenu-text" });
          text.createSpan({ cls: "finenotes-x-aimenu-label", text: item.label });
          if (item.reason && (!item.enabled || toggle))
            text.createSpan({ cls: "finenotes-x-aimenu-reason", text: item.reason });
          button.disabled = !item.enabled;
          button.setAttribute("aria-disabled", String(!item.enabled));
          if (toggle) {
            let on = item.on === true;
            button
              .createSpan({ cls: "finenotes-x-switch" })
              .createSpan({ cls: "finenotes-x-switch-thumb" });
            const sync = (): void => {
              button.toggleClass("is-on", on);
              button.setAttribute("aria-checked", String(on));
            };
            sync();
            button.addEventListener("click", () => {
              on = !on;
              sync();
              if (!control.toggle) throw new Error("No menu switch handler");
              void guard(control.toggle)(item.id, on);
            });
          } else button.addEventListener("click", () => choose(control.run, item.id));
        }
      }
      return;
    }
    case "sticker-picker": {
      const picker = new StickerPicker(
        context.app,
        control.folder,
        parent.createDiv(),
        (choice) =>
          choose(
            control.change,
            choice.kind === "builtin"
              ? { kind: "builtin", id: choice.sticker.id, color: choice.color }
              : { kind: "file", path: choice.file.path },
          ),
        [...control.favorites],
        (ids) => {
          void guard(control.saveFavorites)(ids);
        },
      );
      context.cleanup?.(() => picker.destroy());
      return;
    }
    case "sticky-note-picker": {
      const picker = new StickyNotePicker(parent.createDiv(), (type, color, opacity) =>
        choose(control.change, type, color, opacity),
      );
      context.cleanup?.(() => picker.destroy());
      return;
    }
    case "symbol-grid": {
      const container = context.overlayHost ?? parent;
      const cleanups: (() => void)[] = [];
      const table = parent.createDiv({ cls: "finenotes-x-math-symbols" });
      for (const group of control.groups) {
        const section = table.createDiv({ cls: "finenotes-x-math-symbol-group" });
        section.createDiv({ cls: "finenotes-x-math-symbol-heading", text: group.label });
        const grid = section.createDiv({ cls: "finenotes-x-math-symbol-grid" });
        for (const symbol of group.symbols) {
          const button = grid.createEl("button", {
            cls: "finenotes-x-math-symbol clickable-icon",
            text: symbol,
            attr: {
              "aria-label": `Insert ${symbol}`,
              title: "Tap to insert or drag onto the page",
            },
          });
          let drag: {
            id: number;
            x: number;
            y: number;
            moved: boolean;
            ghost: HTMLElement;
          } | null = null;
          const cancel = (): void => {
            drag?.ghost.remove();
            drag = null;
          };
          cleanups.push(cancel);
          const place = (event: PointerEvent): void => {
            if (!drag) return;
            const bounds = container.getBoundingClientRect();
            drag.ghost.setCssStyles({
              left: `${event.clientX - bounds.left}px`,
              top: `${event.clientY - bounds.top}px`,
            });
          };
          button.addEventListener("pointerdown", (event) => {
            if (event.button !== 0 || event.isPrimary === false) return;
            event.preventDefault();
            cancel();
            drag = {
              id: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              moved: false,
              ghost: container.createDiv({ cls: "finenotes-x-math-symbol-ghost", text: symbol }),
            };
            button.setPointerCapture(event.pointerId);
            place(event);
          });
          button.addEventListener("pointermove", (event) => {
            if (!drag || drag.id !== event.pointerId) return;
            if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) > 7) drag.moved = true;
            place(event);
          });
          button.addEventListener("pointerup", (event) => {
            if (!drag || drag.id !== event.pointerId) return;
            const moved = drag.moved;
            cancel();
            button.releasePointerCapture(event.pointerId);
            void guard(control.place)(
              symbol,
              moved ? { x: event.clientX, y: event.clientY } : null,
            );
          });
          button.addEventListener("pointercancel", cancel);
          button.addEventListener("lostpointercapture", cancel);
          button.addEventListener("click", (event) => {
            if (event.detail === 0) void guard(control.place)(symbol, null);
          });
        }
      }
      const practice = parent.createEl("button", {
        cls: "finenotes-x-math-practice clickable-icon",
        text: "Teach FineNotes my symbols",
      });
      setIcon(practice.createSpan({ cls: "finenotes-x-math-practice-icon" }), "pen-line");
      practice.addEventListener("click", () => {
        void guard(control.practice)();
      });
      context.cleanup?.(() => cleanups.forEach((cleanup) => cleanup()));
    }
  }
}
