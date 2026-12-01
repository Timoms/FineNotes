import { type App, Notice } from "obsidian";
import type { SettingsUi } from "../sdk";
import { SavedPenModal } from "../view/saved-pen-modal";
import { ConfirmModal } from "./confirm-modal";
import { pushRecentColor } from "../model/colors";

/** Host components; ownership and persistence remain with the settings provider. */
export function settingsDialogs(app: App): SettingsUi {
  return {
    recentColors: pushRecentColor,
    editPen: (options) => {
      const modal = new SavedPenModal(app, options);
      modal.open();
      return { dispose: () => modal.close() };
    },
    confirm: (options) => {
      const modal = new ConfirmModal(app, options);
      return { answer: modal.ask(), dispose: () => modal.close() };
    },
    notice: (message) => {
      new Notice(message);
    },
  };
}
