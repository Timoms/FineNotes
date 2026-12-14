import { type App, FuzzySuggestModal, Modal, Notice, Setting, type TFile } from "obsidian";
import type { PdfImportInsertJob } from "../sdk";
import { DialogKeyboard } from "./dialog-keyboard";
import { errorMessage } from "../util/errors";

export class VaultPdfSuggestModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly pick: (file: TFile) => void,
    private readonly onPickerClosed: () => void = () => {},
  ) {
    super(app);
    this.setPlaceholder("Find a PDF in the vault…");
  }
  getItems(): TFile[] {
    return this.app.vault.getFiles().filter((file) => file.extension.toLowerCase() === "pdf");
  }
  getItemText(file: TFile): string {
    return file.path;
  }
  onChooseItem(file: TFile): void {
    this.pick(file);
  }
  override onClose(): void {
    super.onClose();
    this.onPickerClosed();
  }
}

/** Choose source pages before any attachment is saved or notebook changed. */
export class PdfImportModal extends Modal {
  private range = "";
  private all = true;
  private busy = false;
  private importDialogOpen = false;
  private keyboard: DialogKeyboard | null = null;

  constructor(
    app: App,
    private readonly name: string,
    private readonly total: number,
    private readonly insert: (indices: number[]) => Promise<boolean>,
    private readonly runImport: (job: PdfImportInsertJob) => Promise<void>,
    private readonly isPdfImportCurrent: () => boolean,
    private readonly onImportClosed: () => void = () => {},
  ) {
    super(app);
  }

  override onOpen(): void {
    this.importDialogOpen = true;
    this.titleEl.setText("Import PDF");
    this.modalEl.addClass("finenotes-x-dialog");
    this.contentEl.createEl("p", {
      text: `${this.name} · ${this.total} pages. Added after the current page; the original PDF is preserved.`,
    });
    this.keyboard = new DialogKeyboard(this.modalEl);
    new Setting(this.contentEl).setName("Pages").addDropdown((dropdown) =>
      dropdown
        .addOption("all", "All pages")
        .addOption("custom", "Selected pages")
        .onChange((value) => {
          this.all = value === "all";
          row.settingEl.toggle(!this.all);
        }),
    );
    const row = new Setting(this.contentEl)
      .setName("Page range")
      .setDesc("For example: 1-3, 5. Pages are imported in the order entered.");
    row.settingEl.toggle(false);
    row.addText((field) => {
      field.setPlaceholder("1-3, 5").onChange((value) => {
        this.range = value;
      });
      this.keyboard?.watch(field.inputEl, row.settingEl);
    });
    new Setting(this.contentEl)
      .addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText("Import")
          .setCta()
          .onClick(async () => {
            let running = true;
            let begun = false;
            let started = false;
            let finished = false;
            const current = (): boolean =>
              running && this.importDialogOpen && this.isPdfImportCurrent();
            const finish = (): void => {
              if (finished || !begun) return;
              finished = true;
              this.busy = false;
              button.setDisabled(false);
            };
            try {
              await this.runImport({
                get current() {
                  return current();
                },
                all: this.all,
                range: this.range,
                total: this.total,
                invalid: (message) => {
                  if (current())
                    new Notice(message.replace(/export/g, "import").replace(/notebook/g, "PDF"));
                },
                begin: () => {
                  if (!current() || this.busy || begun) return false;
                  begun = true;
                  this.busy = true;
                  button.setDisabled(true);
                  return true;
                },
                insert: async (indices) => {
                  if (
                    !current() ||
                    !begun ||
                    started ||
                    indices.length === 0 ||
                    new Set(indices).size !== indices.length ||
                    indices.some(
                      (index) => !Number.isInteger(index) || index < 0 || index >= this.total,
                    )
                  )
                    throw new Error("The PDF import is unavailable.");
                  started = true;
                  return this.insert([...indices]);
                },
                success: () => {
                  if (current()) this.close();
                },
                refused: () => {
                  if (current())
                    new Notice(
                      "PDF import stopped: the notebook is no longer available for editing.",
                    );
                },
                failure: (error) => {
                  if (current())
                    new Notice(`FolioWorks: couldn't import PDF — ${errorMessage(error)}`, 8000);
                },
                finish,
              });
            } finally {
              running = false;
              finish();
            }
          }),
      )
      .addButton((button) =>
        button
          .setClass("clickable-icon")
          .setButtonText("Cancel")
          .onClick(() => {
            if (!this.busy) this.close();
          }),
      );
  }
  override onClose(): void {
    this.importDialogOpen = false;
    this.keyboard?.end();
    this.contentEl.empty();
    this.onImportClosed();
  }
}
